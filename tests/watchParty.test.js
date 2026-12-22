const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const source = fs.readFileSync(path.resolve(__dirname, '../src/common/WatchParty/engine.ts'), 'utf8');
const compiled = { exports: {} };
new Function('exports', ts.transpileModule(source, { compilerOptions: { ...ts.readConfigFile(path.resolve(__dirname, '../tsconfig.json'), ts.sys.readFile).config.compilerOptions, module: 'commonjs' } }).outputText)(compiled.exports);
const { Engine, cleanLink, isPublicSource } = compiled.exports;

// Simulated world: 50 ms steps, skewed clocks, network delay, message loss, imperfect players.
let clock, queue, seed;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

class FakePlayer {
    constructor(info, { load = 1000, start = 0, rate = 1 } = {}) {
        Object.assign(this, { info, time: start, paused: false, speed: 1, stalled: load, loadedAt: clock + load, seeks: 0, rate });
    }
    read() {
        const loaded = clock >= this.loadedAt;
        return { loaded, buffering: this.stalled > 0, paused: loaded ? this.paused : null, time: loaded ? this.time : null, duration: 7200000, speed: this.speed };
    }
    setPaused(value) { this.paused = value; }
    setTime(value) { this.time = value; this.stalled = 300; this.seeks++; }
    setSpeed(value) { this.speed = value; }
    step(ms) {
        if (this.stalled > 0) this.stalled -= ms;
        else if (!this.paused) this.time += ms * this.speed * this.rate;
    }
}

const film = (key) => ({ key, type: 'movie', id: key, videoId: key, title: key, source: 'x', torrent: null });
const world = (options = {}) => {
    clock = 1e9; queue = []; seed = 42;
    const members = [];
    const { delay = 90, jitter = 60, loss = 0 } = options;
    const add = (id, skew, created) => {
        const member = { player: null, notices: [], opened: [], offline: false };
        member.engine = new Engine(id, id, created, {
            send: (message) => members.forEach((other) => {
                if (other !== member && !member.offline && random() >= loss) queue.push({ at: clock + delay + random() * jitter, other, text: JSON.stringify(message) });
            }),
            open: (room) => { member.opened.push(room.key); options.onOpen?.(member, room); },
            notice: (kind) => member.notices.push(kind),
            change: () => {},
        }, () => clock + skew);
        member.watch = (player) => { member.player = player; member.engine.attach(player); };
        members.push(member);
        member.engine.send();
        return member;
    };
    const run = (ms) => {
        for (let t = 0; t < ms; t += 50) {
            clock += 50;
            const due = queue.filter((item) => item.at <= clock);
            queue = queue.filter((item) => item.at > clock);
            due.forEach(({ other, text }) => !other.offline && other.engine.receive(JSON.parse(text)));
            members.forEach((member) => {
                member.player?.step(50);
                if (clock % 250 === 0 && !member.dead) member.engine.tick();
            });
        }
    };
    return { add, run };
};
const gap = (a, b) => Math.abs(a.player.time - b.player.time);
const autoOpen = (settings) => ({ ...settings, onOpen: (member, room) => member.watch(new FakePlayer(film(room.key), { load: 4000, start: settings.guestStart ?? 0 })) });

describe('watch party', () => {
    test('both wait for the slower one, then start together despite clock skew', () => {
        const { add, run } = world(autoOpen({ guestStart: 900000 }));
        const a = add('a', 0, true), b = add('b', 47000, false);
        a.watch(new FakePlayer(film('m1'), { load: 1000, start: 60000 }));
        run(3000);
        expect(a.player.paused).toBe(true);
        expect(b.opened).toEqual(['m1']);
        run(12000);
        expect([a.player.paused, b.player.paused]).toEqual([false, false]);
        expect(a.player.time).toBeGreaterThan(62000);
        expect(a.player.time).toBeLessThan(80000);
        expect(gap(a, b)).toBeLessThan(200);
    });

    test('pause, play and seek from either side, with 20% message loss', () => {
        const { add, run } = world(autoOpen({ loss: 0.2 }));
        const a = add('a', -3000, true), b = add('b', 8000, false);
        a.watch(new FakePlayer(film('m1')));
        run(20000);
        b.engine.userPaused(true); run(5000);
        expect([a.player.paused, b.player.paused]).toEqual([true, true]);
        expect(gap(a, b)).toBeLessThan(450);
        a.engine.userPaused(false); run(5000);
        expect([a.player.paused, b.player.paused]).toEqual([false, false]);
        b.engine.userSeek(3000000); run(9000);
        expect(a.player.time).toBeGreaterThan(3000000);
        expect(gap(a, b)).toBeLessThan(250);
    });

    test('one side buffering holds the other', () => {
        const { add, run } = world(autoOpen({}));
        const a = add('a', 0, true), b = add('b', 0, false);
        a.watch(new FakePlayer(film('m1'))); run(15000);
        b.player.stalled = 10000; run(5000);
        expect(a.player.paused).toBe(true);
        run(10000);
        expect([a.player.paused, b.player.paused]).toEqual([false, false]);
        expect(gap(a, b)).toBeLessThan(250);
    });

    test('small drift is fixed by speed, without seeking', () => {
        const { add, run } = world(autoOpen({}));
        const a = add('a', 0, true), b = add('b', 0, false);
        a.watch(new FakePlayer(film('m1'))); run(15000);
        const seeks = b.player.seeks;
        b.player.rate = 1.004; run(300000);
        expect(gap(a, b)).toBeLessThan(350);
        expect(b.player.seeks).toBe(seeks);
    });

    test('start without waiting, and a lost peer does not block', () => {
        const { add, run } = world({});
        const a = add('a', 0, true), b = add('b', 0, false);
        a.watch(new FakePlayer(film('m1'))); run(8000);
        expect(a.player.paused).toBe(true);
        expect(a.engine.blockers().map(({ id }) => id)).toEqual(['b']);
        a.engine.startAnyway(); run(3000);
        expect(a.player.paused).toBe(false);
        b.offline = b.dead = true; run(12000);
        expect(a.engine.peers.size).toBe(0);
        expect(a.player.paused).toBe(false);
    });

    test('next episode on both sides at once settles on one room', () => {
        const { add, run } = world(autoOpen({}));
        const a = add('a', 0, true), b = add('b', 500, false);
        a.watch(new FakePlayer(film('e1'))); run(15000);
        [a, b].forEach((member) => { member.engine.detach(); member.watch(new FakePlayer(film('e2'), { load: 2000 })); });
        run(12000);
        expect(a.engine.room.key).toBe('e2');
        expect([a.player.paused, b.player.paused]).toEqual([false, false]);
        expect(gap(a, b)).toBeLessThan(250);
        expect(b.opened).toEqual(['e1']);
    });

    test('works alone, and stops the clock when the last one leaves', () => {
        const { add, run } = world({});
        const a = add('a', 0, true);
        a.watch(new FakePlayer(film('m1'))); run(5000);
        expect(a.player.paused).toBe(false);
        a.engine.detach(); a.player = null; run(2000);
        const position = a.engine.position(); run(5000);
        expect(a.engine.position()).toBe(position);
    });

    test('bad messages are ignored and private trackers are never shared', () => {
        const { add } = world({});
        const a = add('a', 0, true);
        [null, 5, {}, { v: 1, id: 'x' }, { v: 1, id: 'x', now: 1, room: { key: 5 } }].forEach((message) => a.engine.receive(message));
        expect(a.engine.room).toBe(null);
        expect(isPublicSource('tracker:udp://t.org:80')).toBe(true);
        expect(isPublicSource('tracker:https://t.org/abc/announce')).toBe(false);
        expect(cleanLink({ url: 'https://cdn.example/film.mkv' }).url).toBe('https://cdn.example/film.mkv');
        ['http://127.0.0.1:11470/x', 'http://192.168.1.5/x', 'file:///etc/passwd', 'javascript:1', 5].forEach((url) => expect(cleanLink({ url })).toBe(null));
    });
});
