import React, { useEffect, useReducer, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import classnames from 'classnames';
import party from 'stremio/common/WatchParty/party';
import { cleanCode, createCode, formatCode } from 'stremio/common/WatchParty/channel';
import usePartyNavigation from 'stremio/common/WatchParty/usePartyNavigation';
import getTexts from './texts';
import styles from './styles.less';

const NAME_KEY = 'watch-party-name';
const NOTICE_TIME = 3500;
const IDLE_TIME = 3000;

const readName = () => {
    try { return localStorage.getItem(NAME_KEY) ?? ''; } catch { return ''; }
};

const useIdle = (enabled: boolean) => {
    const [idle, setIdle] = useState(false);
    useEffect(() => {
        setIdle(false);
        if (!enabled) return;
        let timer: ReturnType<typeof setTimeout>;
        const wake = () => {
            setIdle(false);
            clearTimeout(timer);
            timer = setTimeout(() => setIdle(true), IDLE_TIME);
        };
        wake();
        window.addEventListener('mousemove', wake);
        window.addEventListener('keydown', wake);
        return () => {
            clearTimeout(timer);
            window.removeEventListener('mousemove', wake);
            window.removeEventListener('keydown', wake);
        };
    }, [enabled]);
    return idle;
};

const WatchPartyPanel = () => {
    const [, refresh] = useReducer((count) => count + 1, 0);
    const [open, setOpen] = useState(false);
    const [name, setName] = useState(readName);
    const [code, setCode] = useState('');
    const [invalid, setInvalid] = useState(false);
    const [copied, setCopied] = useState(false);
    const copyTimer = useRef<ReturnType<typeof setTimeout>>();
    const { i18n } = useTranslation();
    const text = getTexts(i18n.language);
    const { pathname } = useLocation();
    const inPlayer = pathname.startsWith('/player');
    const inDetails = /^\/(meta)?details?(\/|$)/.test(pathname);
    const openRoom = usePartyNavigation();
    const idle = useIdle(inPlayer && !open);

    useEffect(() => {
        party.on('change', refresh);
        return () => { party.off('change', refresh); };
    }, []);

    const { engine, notice, connected } = party;
    useEffect(() => {
        if (!notice) return;
        const timer = setTimeout(refresh, NOTICE_TIME + 50);
        return () => clearTimeout(timer);
    }, [notice]);

    const start = (roomCode: string, created: boolean) => {
        const displayName = name.trim().slice(0, 40) || '?';
        try { localStorage.setItem(NAME_KEY, displayName); } catch { /* not remembered */ }
        party.start(roomCode, displayName, created).catch((error) => console.error('WatchParty', error));
    };

    const onJoin = (event: React.SyntheticEvent) => {
        event.preventDefault();
        const clean = cleanCode(code);
        setInvalid(clean === null);
        if (clean && name.trim()) start(clean, false);
    };

    const onCopy = () => {
        navigator.clipboard.writeText(formatCode(party.code as string)).then(() => {
            setCopied(true);
            clearTimeout(copyTimer.current);
            copyTimer.current = setTimeout(() => setCopied(false), 2000);
        });
    };

    const room = engine?.room ?? null;
    const peers = engine ? Array.from(engine.peers.values()) : [];
    const shared = room !== null && (room.torrent !== null || room.link !== null);
    const here = room !== null && engine?.player?.info.key === room.key;
    const blockers = room?.hold ? engine?.blockers().filter(({ id }) => id !== engine.id) ?? [] : [];
    const waiting = here && !room.paused && blockers.length > 0;
    const myDuration = here ? engine?.player?.read().duration ?? null : null;
    const lengthsDiffer = myDuration !== null && peers.some((peer) =>
        peer.key === room?.key && peer.duration !== null && Math.abs(peer.duration - myDuration) > 2500);

    const freshNotice = notice && Date.now() - notice.at < NOTICE_TIME ? notice : null;
    const noticeText = freshNotice && ({
        pause: text.pause, play: text.play, seek: text.seek, join: text.joined, leave: text.left, open: text.open,
    } as Record<string, string>)[freshNotice.kind]?.replace('{name}', freshNotice.name);

    const status = (key: string | null, ready: boolean) => key !== room?.key || key === null ? text.browsing : ready ? text.watching : text.loading;

    return (
        <div className={classnames(styles['watch-party'], { [styles['in-player']]: inPlayer, [styles['in-details']]: inDetails })} data-no-focus-lock={true} onKeyDown={(event) => event.stopPropagation()}>
            {
                waiting ?
                    <div className={styles['waiting']} role={'status'}>
                        <span>{text.waiting.replace('{name}', blockers.map((peer) => peer.name).join(', '))}</span>
                        <button className={styles['button']} onClick={() => engine?.startAnyway()}>{text.startAnyway}</button>
                    </div>
                    :
                    noticeText ? <div className={styles['waiting']} role={'status'}>{noticeText}</div> : null
            }
            {
                open ?
                    <div className={styles['panel']}>
                        <div className={styles['header']}>
                            <div className={styles['title']}>{text.title}</div>
                            <button className={styles['close']} aria-label={'×'} onClick={() => setOpen(false)}>×</button>
                        </div>
                        {
                            engine === null ?
                                <form className={styles['body']} onSubmit={onJoin}>
                                    <label className={styles['label']} htmlFor={'watch-party-name'}>{text.name}</label>
                                    <input id={'watch-party-name'} className={styles['input']} value={name} maxLength={40} autoComplete={'off'} onChange={(event) => setName(event.target.value)} />
                                    <button type={'button'} className={classnames(styles['button'], styles['primary'])} disabled={!name.trim()} onClick={() => start(createCode(), true)}>{text.create}</button>
                                    <label className={styles['label']} htmlFor={'watch-party-code'}>{text.or}</label>
                                    <div className={styles['row']}>
                                        <input id={'watch-party-code'} className={styles['input']} placeholder={text.code} value={code} autoComplete={'off'} spellCheck={false} onChange={(event) => { setCode(event.target.value); setInvalid(false); }} onKeyDown={(event) => event.key === 'Enter' && onJoin(event)} />
                                        <button type={'submit'} className={styles['button']} disabled={!name.trim() || !code.trim()}>{text.join}</button>
                                    </div>
                                    {invalid ? <div className={styles['warning']}>{text.badCode}</div> : null}
                                </form>
                                :
                                <div className={styles['body']}>
                                    <div className={styles['row']}>
                                        <div className={styles['code']}>{formatCode(party.code as string)}</div>
                                        <button className={styles['button']} onClick={onCopy}>{copied ? text.copied : text.copy}</button>
                                    </div>
                                    {!connected ? <div className={styles['muted']}>{text.connecting}</div> : null}
                                    {connected && !peers.length ? <div className={styles['muted']}>{text.alone}</div> : null}
                                    <div className={styles['people']}>
                                        <div className={styles['person']}>
                                            <span>{engine.name} ({text.you})</span>
                                            <span className={styles['muted']}>{status(engine.player?.info.key ?? null, here && !engine.blockers().some(({ id }) => id === engine.id))}</span>
                                        </div>
                                        {peers.map((peer) =>
                                            <div key={peer.id} className={styles['person']}>
                                                <span>{peer.name}</span>
                                                <span className={styles['muted']}>{status(peer.key, peer.ready)}</span>
                                            </div>
                                        )}
                                    </div>
                                    {
                                        room === null ?
                                            <div className={styles['muted']}>{text.pick}</div>
                                            :
                                            <>
                                                <div className={styles['label']}>{text.now}</div>
                                                <div>{room.title || room.videoId}</div>
                                                {!here && !shared && room.source ? <div className={styles['source']}>{text.choose}<br />{room.source}</div> : null}
                                                {!here && (shared || (room.videoId && !inDetails)) ? <button className={classnames(styles['button'], styles['primary'])} onClick={() => openRoom(room)}>{text.back}</button> : null}
                                                {lengthsDiffer ? <div className={styles['warning']}>{text.lengths}</div> : null}
                                            </>
                                    }
                                    <button className={styles['button']} onClick={() => party.stop()}>{text.leave}</button>
                                </div>
                        }
                    </div>
                    :
                    <button className={classnames(styles['pill'], { [styles['active']]: engine !== null, [styles['hidden']]: idle })} onClick={() => setOpen(true)}>
                        <span className={styles['dot']} />
                        {text.title}{engine ? ` · ${peers.length + 1}` : ''}
                    </button>
            }
        </div>
    );
};

export default WatchPartyPanel;
