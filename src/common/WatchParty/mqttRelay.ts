// the plain entry has no exports when webpack loads it through require()
import { connect } from 'mqtt/dist/mqtt.esm';
import type { Relay } from './channel';

export const openMqtt = (url: string, topic: string, onData: (data: Uint8Array) => void, onStatus: () => void): Relay => {
    let subscribed = false;
    const client = connect(url, { reconnectPeriod: 5000, connectTimeout: 10000, keepalive: 30, clean: true, queueQoSZero: false });
    client.on('connect', () => client.subscribe(topic, (error) => {
        subscribed = !error;
        onStatus();
    }));
    client.on('close', () => {
        subscribed = false;
        onStatus();
    });
    client.on('error', (error) => console.warn('WatchParty', url, error.message));
    client.on('message', (_topic, payload) => onData(new Uint8Array(payload)));
    return {
        connected: () => client.connected && subscribed,
        send: (payload) => client.publish(topic, payload as any),
        close: () => client.end(),
    };
};
