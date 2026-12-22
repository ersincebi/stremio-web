import { schnorr } from '@noble/curves/secp256k1';
import type { Relay } from './channel';

// Kinds 20000-29999 are passed on to whoever listens and never stored.
const KIND = 20787;
const RETRY = 5000;
const SILENCE = 60000;

const hex = (bytes: Uint8Array): string => Array.from(bytes).map((byte) => byte.toString(16).padStart(2, '0')).join('');
const toBase64 = (bytes: Uint8Array): string => btoa(Array.from(bytes).map((byte) => String.fromCharCode(byte)).join(''));
const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

// a throwaway identity, new on every start
const secret = schnorr.utils.randomPrivateKey();
const pubkey = hex(schnorr.getPublicKey(secret));

const createEvent = async (topic: string, content: string) => {
    const created_at = Math.floor(Date.now() / 1000);
    const tags = [['x', topic]];
    const id = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([0, pubkey, created_at, KIND, tags, content]))));
    return { id: hex(id), pubkey, created_at, kind: KIND, tags, content, sig: hex(schnorr.sign(id, secret)) };
};

export const openNostr = (url: string, topic: string, onData: (data: Uint8Array) => void, onStatus: () => void): Relay => {
    let socket: WebSocket | null = null;
    let ready = false;
    let closed = false;
    let heard = 0;
    let retry: ReturnType<typeof setTimeout>;

    const setReady = (value: boolean) => {
        if (ready === value) return;
        ready = value;
        onStatus();
    };

    const open = () => {
        const current = new WebSocket(url);
        socket = current;
        heard = Date.now();
        current.onopen = () => current.send(JSON.stringify(['REQ', 'party', { kinds: [KIND], '#x': [topic], limit: 0 }]));
        current.onmessage = ({ data }) => {
            heard = Date.now();
            try {
                const [type, id, value] = JSON.parse(data);
                if (type === 'EOSE' && id === 'party') setReady(true);
                if (type === 'EVENT' && id === 'party' && value?.kind === KIND && typeof value.content === 'string') onData(fromBase64(value.content));
                if (type === 'CLOSED' && id === 'party') current.close();
                if (type === 'NOTICE') console.warn('WatchParty', url, id);
            } catch { /* not a relay message */ }
        };
        current.onclose = () => {
            setReady(false);
            clearTimeout(retry);
            if (!closed) retry = setTimeout(open, RETRY);
        };
    };
    open();

    // our own messages come back too, so a long silence means the connection is dead
    const watchdog = setInterval(() => {
        if (socket?.readyState === WebSocket.OPEN && Date.now() - heard > SILENCE) socket.close();
    }, 10000);

    return {
        connected: () => ready,
        send: (payload) => {
            createEvent(topic, toBase64(payload)).then((event) => {
                if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(['EVENT', event]));
            });
        },
        close: () => {
            closed = true;
            clearTimeout(retry);
            clearInterval(watchdog);
            socket?.close();
        },
    };
};
