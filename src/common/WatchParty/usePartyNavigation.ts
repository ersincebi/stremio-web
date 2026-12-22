import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { useCore } from 'stremio/core';
import party from './party';
import type { Room } from './engine';

const CINEMETA = 'https://v3-cinemeta.strem.io/manifest.json';

export const useOpenRoom = () => {
    const navigate = useNavigate();
    const core = useCore();

    return async (room: Room) => {
        const known = room.type && room.id && room.videoId;
        const [type, id, videoId] = [room.type, room.id, room.videoId].map((part) => encodeURIComponent(part ?? ''));
        const names = { name: room.source.split(' · ')[0], description: room.source };
        const { torrent, link } = room;
        const stream = torrent ?
            { ...names, infoHash: torrent.infoHash, fileIdx: torrent.fileIdx, announce: torrent.sources }
            : link?.ytId ? { ...names, ytId: link.ytId }
                : link?.url ? { ...names, url: link.url, ...(link.headers ? { behaviorHints: { notWebReady: true, proxyHeaders: { request: link.headers } } } : {}) }
                    : null;
        if (stream) {
            try {
                const encoded = await core.transport.encodeStream(stream as any);
                if (typeof encoded === 'string') {
                    const addon = encodeURIComponent(CINEMETA);
                    return navigate(`/player/${encodeURIComponent(encoded)}${known ? `/${addon}/${addon}/${type}/${id}/${videoId}` : ''}`);
                }
            } catch (error) {
                console.error('WatchParty', error);
            }
        }
        if (known) navigate(`/detail/${type}/${id}/${videoId}`);
    };
};

const usePartyNavigation = () => {
    const open = useOpenRoom();
    useEffect(() => {
        party.on('open', open);
        return () => { party.off('open', open); };
    });
    return open;
};

export default usePartyNavigation;
