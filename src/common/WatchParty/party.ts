import EventEmitter from 'eventemitter3';
import { Engine } from './engine';
import type { PlayerPort, Room } from './engine';
import { openChannel } from './channel';
import type { Channel } from './channel';

const TICK = 250;

export type Notice = { kind: string, name: string, at: number };

class Party extends EventEmitter {
    code: string | null = null;
    connected = false;
    engine: Engine | null = null;
    notice: Notice | null = null;
    private channel: Channel | null = null;
    private timer: ReturnType<typeof setInterval> | null = null;
    private port: PlayerPort | null = null;

    async start(code: string, name: string, created: boolean) {
        this.stop();
        const engine = new Engine(Math.random().toString(36).slice(2, 12), name, created, {
            send: (message) => this.channel?.send(message),
            open: (room: Room) => this.emit('open', room),
            notice: (kind, who) => {
                this.notice = { kind, name: who, at: Date.now() };
                this.emit('change');
            },
            change: () => this.emit('change'),
        });
        this.code = code;
        this.engine = engine;
        this.emit('change');

        const channel = await openChannel(code, (message) => this.engine === engine && engine.receive(message), (connected) => {
            if (this.engine !== engine) return;
            if (connected && !this.connected) setTimeout(() => this.engine === engine && engine.send(), 50);
            this.connected = connected;
            this.emit('change');
        });
        if (this.engine !== engine) return channel.close();
        this.channel = channel;
        if (this.port) engine.attach(this.port);
        this.timer = setInterval(() => engine.tick(), TICK);
    }

    stop() {
        if (this.timer) clearInterval(this.timer);
        const { channel } = this;
        if (this.engine && channel) {
            this.engine.send(true);
            setTimeout(() => channel.close(), 500);
        }
        this.timer = null;
        this.channel = null;
        this.engine = null;
        this.code = null;
        this.notice = null;
        this.connected = false;
        this.emit('change');
    }

    attach(port: PlayerPort) {
        this.port = port;
        if (this.channel) this.engine?.attach(port);
    }

    detach(port: PlayerPort) {
        if (this.port === port) this.port = null;
        this.engine?.detach();
    }
}

const party = new Party();
if (typeof window !== 'undefined') window.addEventListener('beforeunload', () => party.engine?.send(true));

export default party;
