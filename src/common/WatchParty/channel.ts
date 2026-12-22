// the plain entry has no exports when webpack loads it through require()
import { connect } from 'mqtt/dist/mqtt.esm';
import type { MqttClient } from 'mqtt';

// Two public relays carry only encrypted control messages, never video. Using both at once
// means the party keeps working when one of them is down.
const RELAYS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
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
        if (Array.isArray(custom) && custom.length && custom.every((url) => /^wss?:\/\//.test(url))) return custom;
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

export type Channel = { send: (message: object) => Promise<void>, close: () => void };

export const openChannel = async (code: string, onMessage: (message: unknown) => void, onStatus: (connected: boolean) => void): Promise<Channel> => {
    const { topic, key } = await deriveSecrets(code);
    const seen = new Set<string>();
    const report = () => onStatus(clients.some((client) => client.connected));

    const clients: MqttClient[] = getRelays().map((url) => {
        const client = connect(url, { reconnectPeriod: 3000, connectTimeout: 10000, keepalive: 30, clean: true, queueQoSZero: false });
        client.on('connect', () => client.subscribe(topic, () => report()));
        client.on('close', report);
        client.on('error', (error) => console.warn('WatchParty', url, error.message));
        client.on('message', async (_topic, payload) => {
            let message;
            try {
                if (payload.length > 20000 || payload.length < 29) return;
                const data = new Uint8Array(payload);
                const iv = data.slice(0, 12);
                const id = iv.join();
                if (seen.has(id)) return;
                seen.add(id);
                if (seen.size > 500) seen.delete(seen.values().next().value as string);
                const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data.slice(12));
                message = JSON.parse(new TextDecoder().decode(plain));
            } catch {
                return; // not from this party
            }
            onMessage(message);
        });
        return client;
    });

    return {
        send: async (message) => {
            const iv = crypto.getRandomValues(new Uint8Array(12));
            const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(message)));
            const payload = Buffer.concat([Buffer.from(iv), Buffer.from(body)]);
            clients.forEach((client) => client.connected && client.publish(topic, payload));
        },
        close: () => clients.forEach((client) => client.end()),
    };
};
