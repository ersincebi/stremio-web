const React = require('react');
const { default: party } = require('./party');
const { cleanLink, isPublicSource } = require('./engine');

// Wraps the player's video so that what the user does is shared, and what others do is applied.
const usePartyVideo = (video, { type, id, videoId, stream, title }) => {
    const videoRef = React.useRef(video);
    videoRef.current = video;

    const key = videoId ? `${type}/${id}/${videoId}` : 'manual';
    const active = Boolean(stream);

    const info = React.useMemo(() => ({
        key,
        type: videoId ? type : null,
        id: videoId ? id : null,
        videoId: videoId || null,
        title: title || '',
        source: [stream?.name, stream?.description || stream?.title].filter(Boolean).join(' · '),
        torrent: typeof stream?.infoHash === 'string' ? {
            infoHash: stream.infoHash,
            fileIdx: Number.isInteger(stream.fileIdx) ? stream.fileIdx : null,
            sources: (stream.sources || stream.announce || []).filter(isPublicSource),
        } : null,
        link: typeof stream?.infoHash === 'string' ? null : cleanLink({
            url: stream?.url,
            ytId: stream?.ytId,
            headers: stream?.behaviorHints?.proxyHeaders?.request,
        }),
    }), [key, stream, title]);

    React.useEffect(() => {
        if (!active) return;
        const port = {
            info,
            read: () => {
                const { state, containerRef, clock } = videoRef.current;
                const clockTime = clock.getSnapshot().time;
                const element = containerRef.current?.querySelector('video');
                const live = element && clockTime !== null && Number.isFinite(element.currentTime);
                return {
                    loaded: state.loaded === true,
                    buffering: state.buffering === true || Boolean(element?.seeking),
                    paused: state.paused,
                    time: live ? element.currentTime * 1000 : clockTime,
                    duration: state.duration,
                    speed: state.playbackSpeed,
                };
            },
            setPaused: (value) => videoRef.current.setPaused(value),
            setTime: (value) => videoRef.current.setTime(value),
            setSpeed: (value) => videoRef.current.setPlaybackSpeed(value),
        };
        party.attach(port);
        return () => party.detach(port);
    }, [active, info]);

    const setPaused = React.useCallback((value) => {
        party.engine?.player ? party.engine.userPaused(value) : videoRef.current.setPaused(value);
    }, []);

    const setTime = React.useCallback((value) => {
        party.engine?.player ? party.engine.userSeek(value) : videoRef.current.setTime(value);
    }, []);

    return React.useMemo(() => ({ ...video, setPaused, setTime }), [video, setPaused, setTime]);
};

module.exports = usePartyVideo;
