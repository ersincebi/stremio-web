import { openMqtt } from './mqttRelay';
import { openNostr } from './nostrRelay';

// Public relays carry only encrypted control messages, never video. All are used at once, so the
// party works as long as both sides reach one of them. The first three run on port 443, because
// some networks block everything else.
const RELAYS = [
    'nostr+wss://relay.damus.io',
    'nostr+wss://nos.lol',
    'nostr+wss://relay.primal.net',
    'wss://broker.connectmq.com:8084/mqtt',
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
];
const RELAYS_KEY = 'watch-party-relays';
const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
const CODE_LENGTH = 12;

export const createCode = (): string => {
    let code = '';
    while (code.length < CODE_LENGTH) {
        const byte = crypto.getRandomValues(new Uint8Array(1))[0];
        if (byte < 240) code += ALPHABET[byte % ALPHABET.length];
    }
    return code;
};

export const cleanCode = (text: string): string | null => {
    const code = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return code.length === CODE_LENGTH && code.split('').every((char) => ALPHABET.includes(char)) ? code : null;
};

export const formatCode = (code: string): string => (code.match(/.{4}/g) ?? []).join('-');

const getRelays = (): string[] => {
    try {
        const custom = JSON.parse(localStorage.getItem(RELAYS_KEY) ?? 'null');
        if (Array.isArray(custom) && custom.length && custom.every((url) => /^(nostr\+)?wss?:\/\//.test(url))) return custom;
    } catch { /* use the defaults */ }
    return RELAYS;
};

const deriveSecrets = async (code: string) => {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({
        name: 'PBKDF2', hash: 'SHA-256', iterations: 300000, salt: new TextEncoder().encode('watch-party-v1'),
    }, base, 512);
    const topic = Array.from(new Uint8Array(bits, 32, 16)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
    const key = await crypto.subtle.importKey('raw', new Uint8Array(bits, 0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
    return { topic: `wp1/${topic}`, key };
};

export type Relay = { connected: () => boolean, send: (payload: Uint8Array) => void, close: () => void };
export type Channel = { send: (message: object) => Promise<void>, close: () => void };

export const openChannel = async (code: string, onMessage: (message: unknown) => void, onStatus: (connected: boolean) => void): Promise<Channel> => {
    const { topic, key } = await deriveSecrets(code);
    const seen = new Set<string>();
    const relays: Relay[] = [];
    const report = () => onStatus(relays.some((relay) => relay.connected()));

    const receive = async (data: Uint8Array) => {
        if (data.length > 20000 || data.length < 29) return;
        const iv = data.slice(0, 12);
        const id = iv.join();
        if (seen.has(id)) return;
        seen.add(id);
        if (seen.size > 500) seen.delete(seen.values().next().value as string);
        let message;
        try {
            const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data.slice(12));
            message = JSON.parse(new TextDecoder().decode(plain));
        } catch {
            return; // not from this party
        }
        onMessage(message);
    };

    getRelays().forEach((url) => {
        relays.push(url.startsWith('nostr+') ? openNostr(url.slice(6), topic, receive, report) : openMqtt(url, topic, receive, report));
    });

    return {
        send: async (message) => {
            const iv = crypto.getRandomValues(new Uint8Array(12));
            const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(message))));
            const payload = new Uint8Array(iv.length + body.length);
            payload.set(iv);
            payload.set(body, iv.length);
            relays.forEach((relay) => relay.connected() && relay.send(payload));
        },
        close: () => relays.forEach((relay) => relay.close()),
    };
};
