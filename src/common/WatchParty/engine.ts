// Watch-together sync engine. No React or network code here, so it can be tested on its own.
//
// Every message carries the sender's presence and its copy of the room. The room is a
// last-writer-wins register ordered by (rev, by). `at` is always kept in the local clock.

export type Torrent = { infoHash: string, fileIdx: number | null, sources: string[] };
// A direct link, for sources that are not torrents. It can hold a personal key, so it only ever
// travels inside the encrypted room.
export type Link = { url: string | null, ytId: string | null, headers: Record<string, string> | null };
export type VideoInfo = {
    key: string,
    type: string | null,
    id: string | null,
    videoId: string | null,
    title: string,
    source: string,
    torrent: Torrent | null,
    link: Link | null,
};
export type Room = VideoInfo & {
    rev: number,
    by: string,
    paused: boolean,
    hold: boolean,
    waitAll: boolean,
    skip: string[],
    speed: number,
    position: number | null,
    at: number,
};
export type Peer = { id: string, name: string, key: string | null, ready: boolean, duration: number | null, seen: number };
export type PlayerState = { loaded: boolean, buffering: boolean, paused: boolean | null, time: number | null, duration: number | null, speed: number | null };
export type PlayerPort = {
    info: VideoInfo,
    read: () => PlayerState,
    setPaused: (paused: boolean) => void,
    setTime: (time: number) => void,
    setSpeed: (speed: number) => void,
};
export type Message = {
    v: 1, id: string, name: string, now: number,
    echo: Record<string, [number, number]>,
    key: string | null, ready: boolean, duration: number | null,
    room: Room | null, bye?: boolean,
};
type Clock = { rtt: number, offset: number };
type Hooks = {
    send: (message: Message) => void,
    open: (room: Room) => void,
    notice: (kind: 'pause' | 'play' | 'seek' | 'join' | 'leave' | 'open', name: string) => void,
    change: () => void,
};

const HEARTBEAT = 2000;
const PEER_TIMEOUT = 9000;
const BUFFER_GRACE = 700;
const SEEK_DRIFT = 1500;
const PAUSED_DRIFT = 400;
const NUDGE_START = 180;
const NUDGE_STOP = 50;
const FIRST_STATE_WAIT = 4000;

const str = (value: unknown, max = 300): string => typeof value === 'string' ? value.slice(0, max) : '';
const num = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null;

const cleanTorrent = (value: any): Torrent | null => {
    if (!value || typeof value.infoHash !== 'string' || !/^[0-9a-f]{40}$/i.test(value.infoHash)) return null;
    return {
        infoHash: value.infoHash.toLowerCase(),
        fileIdx: Number.isInteger(value.fileIdx) && value.fileIdx >= 0 ? value.fileIdx : null,
        sources: Array.isArray(value.sources) ? value.sources.filter(isPublicSource).slice(0, 40) : [],
    };
};

const PRIVATE_HOST = /^(localhost|.*\.local|0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[)/i;

// Addresses on one's own computer or network mean nothing to the other side, and must not be opened for them.
export const cleanLink = (value: any): Link | null => {
    if (!value) return null;
    if (typeof value.ytId === 'string' && /^[\w-]{6,20}$/.test(value.ytId)) return { url: null, ytId: value.ytId, headers: null };
    if (typeof value.url !== 'string' || value.url.length > 6000) return null;
    try {
        const { protocol, hostname } = new URL(value.url);
        if (!/^https?:$/.test(protocol) || PRIVATE_HOST.test(hostname)) return null;
    } catch {
        return null;
    }
    const headers: Record<string, string> = {};
    Object.keys(value.headers ?? {}).slice(0, 20).forEach((name) => {
        if (typeof value.headers[name] === 'string') headers[name.slice(0, 100)] = value.headers[name].slice(0, 1000);
    });
    return { url: value.url, ytId: null, headers: Object.keys(headers).length ? headers : null };
};

// Only plain udp trackers and dht nodes are shared: http trackers often carry a personal passkey.
export const isPublicSource = (source: unknown): source is string =>
    typeof source === 'string' && source.length < 300 && /^(tracker:udp:\/\/|dht:)/.test(source) && !/passkey|authkey|token/i.test(source);

const cleanRoom = (value: any): Room | null => {
    if (!value || typeof value.key !== 'string' || !Number.isInteger(value.rev) || num(value.at) === null) return null;
    return {
        rev: value.rev,
        by: str(value.by, 40),
        key: str(value.key),
        type: str(value.type, 40) || null,
        id: str(value.id) || null,
        videoId: str(value.videoId) || null,
        title: str(value.title),
        source: str(value.source, 400),
        torrent: cleanTorrent(value.torrent),
        link: cleanLink(value.link),
        paused: value.paused === true,
        hold: value.hold === true,
        waitAll: value.waitAll === true,
        skip: Array.isArray(value.skip) ? value.skip.map((id: unknown) => str(id, 40)).slice(0, 20) : [],
        speed: Math.min(4, Math.max(0.25, num(value.speed) ?? 1)),
        position: num(value.position),
        at: value.at,
    };
};

export class Engine {
    room: Room | null = null;
    peers = new Map<string, Peer>();
    player: PlayerPort | null = null;

    private clocks = new Map<string, Clock>();
    private lastFrom = new Map<string, [number, number]>();
    private ready = false;
    private unreadySince: number | null = null;
    private started: number;
    private lastSent = 0;
    private quietUntil = 0;
    private pauseQuietUntil = 0;
    private seekTries = 0;
    private nudging = false;
    private leaveAt: number | null = null;

    constructor(readonly id: string, readonly name: string, private created: boolean, private hooks: Hooks, private now: () => number = Date.now) {
        this.started = now();
    }

    // --- room clock

    position(): number | null {
        const { room } = this;
        if (!room || room.position === null) return null;
        if (room.paused || room.hold) return room.position;
        return room.position + Math.max(0, this.now() - room.at) * room.speed;
    }

    private live(): Peer[] {
        return Array.from(this.peers.values());
    }

    blockers(): { id: string, name: string }[] {
        const { room } = this;
        if (!room) return [];
        const blocked = (id: string, key: string | null, ready: boolean) =>
            !room.skip.includes(id) && (key === room.key ? !ready : room.waitAll);
        const result: { id: string, name: string }[] = this.live().filter((peer) => blocked(peer.id, peer.key, peer.ready));
        if (blocked(this.id, this.player?.info.key ?? null, this.ready)) result.push({ id: this.id, name: this.name });
        return result;
    }

    private publish(patch: Partial<Room>) {
        const base = this.room;
        if (!base && !patch.key) return;
        const position = this.position();
        this.room = {
            ...(base as Room),
            position,
            ...patch,
            rev: (base?.rev ?? 0) + 1,
            by: this.id,
            at: this.now(),
        };
        this.send();
        this.hooks.change();
    }

    send(bye = false) {
        const now = this.now();
        this.lastSent = now;
        const echo: Record<string, [number, number]> = {};
        this.lastFrom.forEach(([theirs, mine], id) => echo[id] = [theirs, now - mine]);
        this.hooks.send({
            v: 1, id: this.id, name: this.name, now, echo,
            key: this.player?.info.key ?? null,
            ready: this.ready,
            duration: this.player?.read().duration ?? null,
            room: this.room,
            ...(bye ? { bye } : {}),
        });
    }

    // --- incoming

    receive(raw: any) {
        if (!raw || raw.v !== 1 || typeof raw.id !== 'string' || raw.id === this.id || num(raw.now) === null) return;
        const now = this.now();
        const id = raw.id.slice(0, 40);
        const name = str(raw.name, 40) || '?';

        if (raw.bye === true) {
            if (this.peers.delete(id)) this.hooks.notice('leave', name);
            this.lastFrom.delete(id);
            this.hooks.change();
            return;
        }

        this.lastFrom.set(id, [raw.now, now]);
        const echo = raw.echo?.[this.id];
        if (Array.isArray(echo) && num(echo[0]) !== null && num(echo[1]) !== null) {
            const rtt = Math.max(0, now - echo[0] - echo[1]);
            const best = this.clocks.get(id);
            // the slow growth lets a new route or a clock change replace an old sample
            if (!best || rtt <= best.rtt * 1.02 + 1) this.clocks.set(id, { rtt, offset: raw.now + rtt / 2 - now });
            else best.rtt *= 1.02;
        }
        const offset = this.clocks.get(id)?.offset ?? raw.now + 80 - now;

        const isNew = !this.peers.has(id);
        this.peers.set(id, { id, name, key: str(raw.key) || null, ready: raw.ready === true, duration: num(raw.duration), seen: now });
        if (isNew) {
            this.hooks.notice('join', name);
            this.send();
        }

        const room = cleanRoom(raw.room);
        if (room) {
            room.at -= offset;
            const mine = this.room;
            if (!mine || room.rev > mine.rev || (room.rev === mine.rev && room.by > mine.by)) {
                this.adopt(room, name);
            } else if (room.rev === mine.rev && room.by === mine.by && id === room.by) {
                mine.at = room.at;
            }
        }
        this.hooks.change();
    }

    private adopt(room: Room, name: string) {
        const old = this.room;
        const before = this.position();
        this.room = room;
        this.quietUntil = 0;
        this.seekTries = 0;

        if (old?.key !== room.key) {
            if (this.player?.info.key !== room.key) {
                this.hooks.notice('open', name);
                this.hooks.open(room);
            }
            return;
        }
        if (old.paused !== room.paused) {
            this.hooks.notice(room.paused ? 'pause' : 'play', name);
        } else if (before !== null && room.position !== null && old.hold === room.hold) {
            const after = this.position() as number;
            if (Math.abs(after - before) > 3000) this.hooks.notice('seek', name);
        }
    }

    // --- local player and local user

    attach(player: PlayerPort) {
        this.leaveAt = null;
        const same = this.player?.info.key === player.info.key;
        this.player = player;
        if (same) {
            // the title is only known once the film's details have loaded
            const { room } = this;
            if (room && room.by === this.id && this.inRoomVideo() && room.title !== player.info.title) this.publish({ title: player.info.title });
            return;
        }
        this.ready = false;
        this.unreadySince = null;
        this.quietUntil = 0;
        this.seekTries = 0;
        this.announceVideo();
        this.send();
    }

    detach() {
        // the player is replaced for a moment between episodes
        this.leaveAt = this.now() + 800;
    }

    private announceVideo() {
        const info = this.player?.info;
        if (!info || this.room?.key === info.key) return;
        if (!this.room && !this.created && !this.peers.size && this.now() - this.started < FIRST_STATE_WAIT) return;
        this.publish({ ...info, paused: false, hold: true, waitAll: true, skip: [], speed: 1, position: null });
    }

    private inRoomVideo(): boolean {
        return this.room !== null && this.player?.info.key === this.room.key;
    }

    userPaused(paused: boolean) {
        if (!this.player) return;
        this.player.setPaused(paused || (this.inRoomVideo() && (this.room as Room).hold));
        if (!this.inRoomVideo()) return;
        this.pauseQuietUntil = this.now() + 400;
        this.publish({ paused, position: this.position() ?? this.player.read().time });
    }

    userSeek(time: number) {
        if (!this.player) return;
        this.player.setTime(time);
        if (!this.inRoomVideo()) return;
        this.quietUntil = this.now() + 1500;
        this.publish({ position: time });
    }

    userSpeed(speed: number) {
        if (this.inRoomVideo()) this.publish({ speed });
    }

    startAnyway() {
        const { room } = this;
        if (room) this.publish({ hold: false, waitAll: false, skip: Array.from(new Set(room.skip.concat(this.blockers().map(({ id }) => id)))) });
    }

    // --- loop, called about four times a second

    tick() {
        const now = this.now();
        this.peers.forEach((peer, id) => {
            if (now - peer.seen > PEER_TIMEOUT) {
                this.peers.delete(id);
                this.lastFrom.delete(id);
                this.clocks.delete(id);
                this.hooks.notice('leave', peer.name);
                this.hooks.change();
            }
        });

        if (this.leaveAt !== null && now >= this.leaveAt) this.finishLeave();
        if (this.player && this.leaveAt === null) {
            this.announceVideo();
            if (this.inRoomVideo()) this.follow(this.player, this.room as Room, now);
        }
        this.release(now);
        if (now - this.lastSent >= HEARTBEAT) this.send();
    }

    private finishLeave() {
        const { room } = this;
        const watching = this.inRoomVideo();
        this.leaveAt = null;
        this.player = null;
        this.ready = false;
        // nobody is left in the video: stop the shared clock so it can be resumed from here
        if (watching && room && !room.paused && !this.live().some((peer) => peer.key === room.key)) this.publish({ paused: true });
        else this.send();
        this.hooks.change();
    }

    private release(now: number) {
        const { room } = this;
        if (!room?.hold || this.blockers().length) return;
        // the lowest id lets go, the others only step in if that message never came
        const first = this.live().every((peer) => peer.key !== room.key || peer.id > this.id);
        if (this.inRoomVideo() && (first || now - room.at > 1500 + HEARTBEAT)) {
            this.publish({ hold: false, waitAll: false, position: room.position ?? this.player?.read().time ?? 0 });
        }
    }

    private follow(player: PlayerPort, room: Room, now: number) {
        const state = player.read();
        const loaded = state.loaded && state.time !== null && state.duration !== null;
        const rawReady = loaded && !state.buffering;

        if (rawReady) this.unreadySince = null;
        else if (this.unreadySince === null) this.unreadySince = now;
        const ready = rawReady || (this.ready && loaded && now - (this.unreadySince as number) < BUFFER_GRACE);
        if (ready !== this.ready) {
            this.ready = ready;
            if (ready && room.position === null && room.by === this.id) this.publish({ position: state.time });
            else this.send();
            this.hooks.change();
        }
        if (ready && room.skip.includes(this.id)) this.publish({ skip: room.skip.filter((id) => id !== this.id) });
        if (!ready && !room.hold && !room.paused && !room.skip.includes(this.id)) this.publish({ hold: true });
        if (!loaded) return;

        const current = this.room as Room;
        const paused = current.paused || current.hold;
        if (state.paused !== null && state.paused !== paused && now >= this.pauseQuietUntil) {
            this.pauseQuietUntil = now + 400;
            player.setPaused(paused);
        }

        const target = this.position();
        const time = state.time as number;
        if (target === null || target > (state.duration as number) - 1000) return;
        const drift = time - target;
        // seeking a stalled video only makes it load again, so small gaps wait until it is ready
        if (!rawReady && Math.abs(drift) < 10000) return;
        if (Math.abs(drift) > (paused ? PAUSED_DRIFT : SEEK_DRIFT)) {
            if (now >= this.quietUntil) {
                // a source that cannot land where it is told must not be hammered with seeks
                this.quietUntil = now + Math.min(20000, 1500 * 2 ** this.seekTries);
                this.seekTries++;
                player.setTime(Math.max(0, Math.round(target)));
            }
        } else if (Math.abs(drift) < NUDGE_START) {
            this.seekTries = 0;
        }

        if (paused || Math.abs(drift) < NUDGE_STOP || Math.abs(drift) > SEEK_DRIFT) this.nudging = false;
        else if (Math.abs(drift) > NUDGE_START) this.nudging = true;
        const speed = this.nudging ? current.speed * (drift > 0 ? 0.95 : 1.05) : current.speed;
        if (state.speed !== null && Math.abs(state.speed - speed) > 0.001) player.setSpeed(speed);
    }
}
