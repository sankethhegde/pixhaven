// Video player (v2.0 Phase B): the built-in Chromium player (hardware decoding) with our own controls.
// Files it cannot open come through FFmpeg as a stream; then seeking restarts the stream at the new place, so the
// clock is "base + currentTime". Subtitles are drawn by us for the same reason.
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import type { MediaEntry, MediaInfo, PlayerCaps, PlayInfo, PlayProblem, PlayStream, SubtitleCue, SubtitleTrack } from '@shared/types';
import { api, errorText, fmtClock } from '../api';
import { Icon } from './ui';
import { useLite } from '../lite';
import { ClearView, lowQuality } from './ClearView';
import { Stars, TagEditor } from './Tags';
import { MoreLikeThis } from './MoreLikeThis';
import * as T from '../tags';

interface Props {
  items: MediaEntry[];
  index: number;
  infos: Map<string, MediaInfo>;
  onIndex: (i: number) => void;
  onClose: () => void;
  playlist?: string;          // v2.1 (PLAY-08): playing a playlist; it goes on to the next video by itself
  embedded?: boolean;         // 1.0.5: inside the Library's watch page instead of over the whole window
  active?: boolean;           // embedded: its tab and page are on screen (keys go to it; hidden, it pauses)
  mini?: boolean;             // 1.2.1: playing on in the small player while another tab is open
  onMiniBack?: () => void;    // the small player's "Back to the video"
  onMiniClose?: () => void;   // the small player's close: pause and put it away
  onPlayingChange?: (playing: boolean) => void;
}

/** 1.2.1: only one video plays at a time; a player that starts tells the others. */
const PLAY_EVENT = 'pixhaven:play';
let playerIds = 0;

let capsCache: PlayerCaps | null = null;
/** What this computer's built-in player decodes (asked once). */
export function playerCaps(): PlayerCaps {
  if (!capsCache) {
    const v = document.createElement('video');
    capsCache = {
      hevc: v.canPlayType('video/mp4; codecs="hvc1.1.6.L150.90"') !== '' || MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L150.90"'),
      av1: v.canPlayType('video/mp4; codecs="av01.0.08M.08"') !== '',
      mkv: v.canPlayType('video/x-matroska; codecs="avc1.640028"') !== '',
    };
  }
  return capsCache;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

export function Player({ items, index, infos, onIndex, onClose, playlist, embedded = false, active = true, mini = false, onMiniBack, onMiniClose, onPlayingChange }: Props) {
  const [id] = useState(() => ++playerIds);
  const item = items[index];
  const video = useRef<HTMLVideoElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const [info, setInfo] = useState<PlayInfo | null>(null);
  const [stream, setStream] = useState<PlayStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 1.2.3 (PIX-8): why it will not play (asked of the main process once something fails), a repair in progress, the
  // repaired copy playing instead of the original, and Try again.
  const [problem, setProblem] = useState<PlayProblem | null>(null);
  const [fixing, setFixing] = useState(false);
  const [repaired, setRepaired] = useState<{ for: string; path: string; how: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const src = repaired?.for === item.path ? repaired.path : item.path;
  const srcRef = useRef(src);
  srcRef.current = src;
  // 1.2.3 (PIX-9): Clear view: by itself for 360p and below; the button turns it on or off for this video.
  const [clearChoice, setClearChoice] = useState<{ for: string; on: boolean } | null>(null);
  const [clearFailed, setClearFailed] = useState(false);
  const lite = useLite();
  const [now, setNow] = useState(0);
  const [paused, setPaused] = useState(true);
  const [waiting, setWaiting] = useState(true);
  const [volume, setVolume] = useState(() => Number(store.get('player.volume') ?? 1));
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [audio, setAudio] = useState(0);
  const [subs, setSubs] = useState<SubtitleTrack[]>([]);
  const [subId, setSubId] = useState<string | null>(null);
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [menu, setMenu] = useState<'speed' | 'audio' | 'subs' | null>(null);
  const [resume, setResume] = useState<number | null>(null);
  const pendingResume = useRef<number | null>(null);
  const [resumedAt, setResumedAt] = useState<number | null>(null);   // 1.0.8: "Resumed at 3:12 · Start over"
  const [full, setFull] = useState(false);
  const [idle, setIdle] = useState(false);
  const [woken, setWoken] = useState(0);
  const [hover, setHover] = useState<{ x: number; t: number; img?: string } | null>(null);
  // PLAY-07: labels and stars beside the player (remembered open/closed).
  const [tagsOpen, setTagsOpen] = useState(() => store.get('player.tags') === '1');
  T.useTags();
  useEffect(() => { store.set('player.tags', tagsOpen ? '1' : '0'); }, [tagsOpen]);
  // 1.0.13: More like this (i): full screen and the window player; it and the labels panel take turns on the right.
  const [moreOpen, setMoreOpen] = useState(false);
  const toggleMore = () => { setMoreOpen(o => !o); setTagsOpen(false); };
  useEffect(() => { void T.loadFor([T.ref(item)]); }, [item]);
  const frames = useRef(new Map<number, string>());
  const pendingSeek = useRef<number | null>(null);
  const lastSave = useRef(0);
  const [wantPlay, setWantPlay] = useState(true);
  const [skipping, setSkipping] = useState(false);
  const wantPlayRef = useRef(true);      // what the user asked for, apart from the hidden skip

  const base = stream?.base ?? 0;
  const duration = info?.duration || (video.current && Number.isFinite(video.current.duration) ? video.current.duration : 0);
  const timeNow = () => base + (video.current?.currentTime ?? 0);
  const latest = useRef({ base, duration });
  const lastTime = useRef<number | null>(null);   // where it is now (seconds into the video), for saving on close
  latest.current = { base, duration };

  // ---- open the file ----
  useEffect(() => {
    let live = true;
    let session: string | null = null;
    // 1.2.5: a jump still under way in the last video is not carried over (the new one stayed black, waiting for that time).
    pendingSeek.current = null; pendingResume.current = null; setSkipping(false); wantPlayRef.current = true;
    lastTime.current = null; setInfo(null); setStream(null); setError(null); setProblem(null); setNow(0); setCues([]); setSubId(null); setAudio(0); setResume(null); setWaiting(true);
    frames.current.clear();
    api.player.open(src, playerCaps()).then(i => {
      session = i.session;
      if (!live) { void api.player.close(i.session); return; }
      // 1.0.8: no question: it carries on where you stopped (a chip offers Start over).
      pendingSeek.current = null;
      setInfo(i); setSubs(i.subtitles); setResume(null); setWantPlay(true); pendingResume.current = i.resumeAt; setResumedAt(null);
      setStream({ url: i.url, base: i.base, mode: i.mode, reason: i.reason, encoder: i.encoder });
    }).catch(e => { if (live) fail(errorText(e)); });
    return () => {
      live = false;
      // 1.0.8: the last time seen while playing (closing removes the <video> first, which used to lose the last few s).
      const { duration: d } = latest.current;
      const at = lastTime.current;
      if (session && d && at !== null) void api.player.position(item.path, at, d);
      if (session) void api.player.close(session);
      void api.player.playing(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, attempt]);

  /** 1.2.3 (PIX-8): it will not play. Shows what was said straight away, then asks why (file gone, drive not
   *  connected, damaged, incomplete…) and what can be done. */
  const fail = (text: string, ctx: { reached?: number; duration?: number } = {}) => {
    const forSrc = src;
    setError(text || 'This video could not be played.');
    setProblem(null);
    api.player.diagnose(forSrc, { error: text, ...ctx }, info?.session)
      .then(p => { if (srcRef.current === forSrc) setProblem(p); })
      .catch(() => {});
  };
  const retry = () => setAttempt(a => a + 1);
  const showFile = () => {
    const missing = problem?.kind === 'missing';
    void api.showItem(missing ? src.replace(/[\\/][^\\/]*$/, '') : src);
  };
  const repairIt = async () => {
    setFixing(true);
    try {
      const r = await api.player.repair(src);
      setRepaired({ for: item.path, path: r.path, how: r.how });
    } catch (e) {
      setProblem(p => p && { ...p, title: 'No repaired copy could be made', detail: errorText(e), fixes: p.fixes.filter(f => f !== 'repair') });
    } finally { setFixing(false); }
  };
  useEffect(() => { setFixing(false); setClearFailed(false); }, [item.path]);

  // Volume and speed survive stream reloads.
  useEffect(() => { const v = video.current; if (v) { v.volume = volume; v.muted = muted; v.playbackRate = speed; } store.set('player.volume', String(volume)); }, [volume, muted, speed, stream]);

  /** A new source: the <video> is recreated (keyed by URL) and starts by itself when `play`. */
  const loadStream = useCallback((s: PlayStream, play = true, target?: number) => {
    // A copied stream starts on the keyframe before the wanted time: catchUp() skips the gap.
    pendingSeek.current = s.mode !== 'direct' && target !== undefined && target > s.base + 0.1 ? target : null;
    setWantPlay(play || pendingSeek.current !== null);   // the skip needs the video running; it pauses again after
    wantPlayRef.current = play;
    setStream(s);
    setWaiting(true);
    if (!play) setPaused(true);
  }, []);

  const seekTo = useCallback(async (t: number, play?: boolean) => {
    if (!info || !stream) return;
    const target = Math.max(0, Math.min(duration ? duration - 0.25 : t, t));
    setNow(target);
    if (stream.mode === 'direct') { const v = video.current; if (v) { v.currentTime = target; if (play) void v.play().catch(() => {}); } return; }
    // Streams can't seek inside themselves (no byte ranges): FFmpeg restarts at the new place.
    const v = video.current;
    // 1.2.5: a <video> that has not started yet (jumping again quickly) says nothing about being paused: what was asked does.
    const wasPaused = !v || pendingSeek.current !== null || !v.played.length ? !wantPlayRef.current : v.paused;
    try {
      const s = await api.player.seek(info.session, target);
      if (srcRef.current === src) loadStream(s, play ?? !wasPaused, target);      // 1.2.5: another video is open by now: not for that one
    } catch (e) { if (srcRef.current === src) fail(errorText(e)); }
  }, [info, stream, base, duration, loadStream, src]);

  const togglePlay = useCallback(() => {
    const v = video.current;
    if (!v || resume !== null) return;
    wantPlayRef.current = v.paused;
    if (v.paused) void v.play().catch(() => {}); else v.pause();
  }, [resume]);

  const onMediaError = async () => {
    if (!info || !stream) return;
    const said = video.current?.error?.message ?? '';
    if (stream.mode === 'transcode') { fail(`The player could not show it, even after converting it.${said ? `\n${said}` : ''}`); return; }
    try { loadStream(await api.player.seek(info.session, timeNow(), { fallback: true })); } catch (e) { fail(errorText(e)); }
  };

  // Direct play that "works" but shows no picture (a codec the GPU lacks): treat it as an error.
  const onLoaded = () => {
    const v = video.current!;
    if (info && info.width > 0 && v.videoWidth === 0) { void onMediaError(); return; }
    catchUp();
  };
  /**
   * Exact position in a copied stream: it starts on the keyframe before the wanted time and the player can't seek
   * inside a stream, so the gap (usually under 2 s) is played hidden and muted at 16× and the picture shown from there.
   */
  const skipLoop = useRef<HTMLVideoElement | null>(null);   // the <video> being skipped (a new source makes a new one)
  const catchUp = () => {
    const v = video.current;
    if (!v || pendingSeek.current === null || !stream || skipLoop.current === v) return;
    skipLoop.current = v;
    setSkipping(true);
    // Checked on every frame, slowing down near the target so it stops within a frame or two.
    const step = () => {
      const want = pendingSeek.current;
      if (want === null || video.current !== v) { if (skipLoop.current === v) skipLoop.current = null; return; }
      const remaining = want - stream.base - v.currentTime;
      if (remaining > 0.03) {
        v.muted = true;
        v.playbackRate = Math.min(16, Math.max(1, remaining * 20));
        if (v.paused) void v.play().catch(() => {});
        v.requestVideoFrameCallback(step);
        return;
      }
      pendingSeek.current = null;
      skipLoop.current = null;
      setSkipping(false);
      v.muted = muted;
      v.playbackRate = speed;
      if (!wantPlayRef.current) { v.pause(); setWantPlay(false); }
    };
    step();
  };

  const savePos = useCallback((force = false) => {
    const v = video.current;
    if (!v || !duration || resume !== null) return;
    if (!force && Date.now() - lastSave.current < 5000) return;
    lastSave.current = Date.now();
    void api.player.position(item.path, base + v.currentTime, duration);
  }, [item.path, base, duration, resume]);

  // ---- subtitles ----
  const chooseSubs = async (id: string | null) => {
    setMenu(null); setSubId(id); setCues([]);
    if (!id || !info) return;
    try { setCues(await api.player.subtitles(info.session, id)); } catch (e) { setError(errorText(e)); setSubId(null); }
  };
  const loadSubFile = async () => {
    setMenu(null);
    if (!info) return;
    const r = await api.player.loadSubtitle(info.session);
    if (r) { setSubs(r.tracks); await chooseSubs(r.id); }
  };
  const cue = subId ? cues.find(c => now >= c.start && now <= c.end) : undefined;

  const chooseAudio = async (i: number) => {
    setMenu(null);
    if (!info || i === audio) return;
    setAudio(i);
    const at = timeNow();
    try { loadStream(await api.player.seek(info.session, at, { audio: i }), !(video.current?.paused ?? false), at); } catch (e) { setError(errorText(e)); }
  };

  // ---- next / previous video in the folder ----
  const videoAt = (dir: 1 | -1) => { for (let i = index + dir; i >= 0 && i < items.length; i += dir) if (items[i].kind === 'video') return i; return -1; };
  const prev = videoAt(-1), next = videoAt(1);

  const toggleFull = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void shell.current?.requestFullscreen(); };
  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);

  // 1.0.8: once the video is ready, carry on where it was left (no question asked).
  useEffect(() => {
    const t = pendingResume.current;
    if (t === null || !info || !stream) return;
    pendingResume.current = null;
    setResumedAt(t);
    void seekTo(t, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, stream]);
  useEffect(() => { if (resumedAt === null) return; const h = setTimeout(() => setResumedAt(null), 10000); return () => clearTimeout(h); }, [resumedAt]);

  // Embedded in a tab or page that is no longer on screen: pause (it would keep playing unseen).
  // 1.2.1: unless it carries on in the small player (WatchPage decides).
  useEffect(() => { if (!active && !mini) video.current?.pause(); }, [active, mini]);
  useEffect(() => {
    // Another video started: this one pauses, and the small player (if it is in it) goes away.
    const other = (e: Event) => { if ((e as CustomEvent<number>).detail === id) return; video.current?.pause(); if (miniRef.current) miniRef.current(); };
    window.addEventListener(PLAY_EVENT, other);
    return () => window.removeEventListener(PLAY_EVENT, other);
  }, [id]);
  const miniRef = useRef<(() => void) | null>(null);
  miniRef.current = mini ? onMiniClose ?? null : null;
  useEffect(() => { onPlayingChange?.(!paused); }, [paused, onPlayingChange]);

  // ---- keyboard (PLAY-04) ----
  useEffect(() => {
    if (!active) return;
    const key = (e: KeyboardEvent) => {
      if (embedded && (e.ctrlKey || e.metaKey || e.altKey)) return;   // Library tab shortcuts (Ctrl+T, Ctrl+Tab…)
      if (embedded && document.querySelector('[role="dialog"]')) return;
      if ((e.target as HTMLElement)?.tagName === 'INPUT' && (e.target as HTMLInputElement).type !== 'range') return;
      const k = e.key;
      if (k === ' ' || k === 'k') togglePlay();
      else if (k === 'ArrowRight') void seekTo(timeNow() + (e.shiftKey ? 30 : 5));
      else if (k === 'ArrowLeft') void seekTo(timeNow() - (e.shiftKey ? 30 : 5));
      else if (k === 'l') void seekTo(timeNow() + 10);
      else if (k === 'j') void seekTo(timeNow() - 10);
      else if (k === 'ArrowUp') setVolume(v => Math.min(1, +(v + 0.1).toFixed(2)));
      else if (k === 'ArrowDown') setVolume(v => Math.max(0, +(v - 0.1).toFixed(2)));
      else if (k === 'f') toggleFull();
      else if (k === 'm') setMuted(m => !m);
      else if (k === 'n' || k === 'PageDown') { if (next >= 0) onIndex(next); }
      else if (k === 'p' || k === 'PageUp') { if (prev >= 0) onIndex(prev); }
      else if (k === '>' ) setSpeed(s => SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(s) + 1)]);
      else if (k === '<') setSpeed(s => SPEEDS[Math.max(0, SPEEDS.indexOf(s) - 1)]);
      else if (k === 'Escape') { if (menu) setMenu(null); else if (document.fullscreenElement) void document.exitFullscreen(); else onClose(); }
      else if (k === 'Home') void seekTo(0);
      else if (/^[0-5]$/.test(k)) void T.setStars([T.ref(item)], Number(k));   // PLAY-04: 1–5 stars, 0 clears
      else if (k === 's' || k === 'S') { setTagsOpen(o => !o); setMoreOpen(false); }
      else if ((k === 'i' || k === 'I') && (full || !embedded)) toggleMore();
      else if ((k === 'c' || k === 'C') && stream && !clearFailed) setClearChoice({ for: item.path, on: !clearOn });   // 1.2.3 Clear view
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  });

  // Controls and pointer fade out while playing.
  useEffect(() => {
    // The labels panel keeps the controls up beside the window player; in full screen it fades with them (1.0.6),
    // unless you are typing a label.
    if (paused || menu || hover || ((tagsOpen || moreOpen) && !embedded && !full) || document.activeElement?.matches('[data-tags-panel] input')) { setIdle(false); return; }
    const t = setTimeout(() => setIdle(true), 2500);
    return () => clearTimeout(t);
    // 1.0.6: restarted by the mouse (wake), not by the playing time — that changed several times a second, so the
    // controls never faded.
  }, [paused, menu, hover, woken, tagsOpen, moreOpen, full]);
  const lastWake = useRef(0);
  const wake = () => {   // at most twice a second: a mouse move must not redraw the player on every event
    if (idle) setIdle(false);
    const t = performance.now();
    if (idle || t - lastWake.current > 500) { lastWake.current = t; setWoken(w => w + 1); }
  };

  // ---- seek bar preview ----
  const step = Math.max(2, duration / 150);
  const onBarMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!duration) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(r.width, e.clientX - r.left));
    const t = (x / r.width) * duration;
    const bucket = Math.round(t / step);
    setHover({ x, t, img: frames.current.get(bucket) });
    if (!frames.current.has(bucket)) {
      frames.current.set(bucket, '');
      void api.player.frame(src, bucket * step).then(img => {
        frames.current.set(bucket, img);
        setHover(h => (h && Math.round(h.t / step) === bucket ? { ...h, img } : h));
      }).catch(() => {});
    }
  };
  const onBarClick = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    void seekTo(((e.clientX - r.left) / r.width) * duration);
  };

  const pct = duration ? Math.min(100, (now / duration) * 100) : 0;
  const thumb = infos.get(item.path)?.thumb;
  // 1.2.3 (PIX-9): Clear view, by itself for 360p and below unless turned off for this video; stronger on those.
  const autoClear = !!info && lowQuality(info.width, info.height);
  // 1.2.4 (PIX-11): in Saver mode it never comes on by itself, only with its button or C.
  const clearOn = !clearFailed && (clearChoice?.for === item.path ? clearChoice.on : autoClear && !lite.on);
  const clearAmount = autoClear ? 1 : 0.6;
  const btn = 'h-9 min-w-9 px-2 rounded-lg hover:bg-white/15 flex items-center justify-center gap-1 text-sm';

  return (
    <div ref={shell} className={`${embedded ? 'relative w-full h-full' : 'fixed inset-0 z-40'} bg-black text-white flex flex-col select-none overflow-hidden ${mini ? 'group/mini' : ''} ${idle && !mini ? 'cursor-none' : ''}`}
      role={embedded ? 'region' : 'dialog'} aria-label={`Player: ${item.name}`} onMouseMove={wake} data-embedded={embedded || undefined} data-mini={mini || undefined}>
      {mini && <MiniControls name={item.name} paused={paused} pct={duration ? Math.min(100, (now / duration) * 100) : 0} time={`${fmtClock(now)} / ${fmtClock(duration)}`}
        onToggle={togglePlay} onBack={() => onMiniBack?.()} onClose={() => onMiniClose?.()} onNext={next >= 0 ? () => onIndex(next) : undefined} />}
      {/* top bar */}
      <div className={`${mini ? 'hidden' : ''} absolute top-0 inset-x-0 z-10 flex items-center gap-3 px-4 h-14 bg-gradient-to-b from-black/80 to-transparent transition-opacity ${idle ? 'opacity-0' : ''}`}>
        {/* v2.11: back arrow on the left (leaves full screen first), close on the right */}
        <button onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else onClose(); }} className={btn}
          aria-label="Back to the list" title={full ? 'Leave full screen' : 'Back to the list'}><Icon name="back" /></button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0"><span className="font-medium truncate" data-testid="player-name">{item.name}</span>
            {(T.tagsOf(item.path)?.stars ?? 0) > 0 && <Stars value={T.tagsOf(item.path)!.stars} size={13} />}
            {src !== item.path && <span className="shrink-0 text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200" title={src} data-testid="player-repaired">Repaired copy</span>}</div>
          <div className="text-xs text-white/60 truncate" data-testid="player-mode">
            {playlist && <span className="text-white/90 mr-2" data-testid="player-playlist">▶ {playlist} · {items.slice(0, index + 1).filter(i => i.kind === 'video').length} of {items.filter(i => i.kind === 'video').length}</span>}
            {info ? [info.width ? `${info.width}×${info.height}` : '', info.videoCodec.toUpperCase(), stream?.reason, stream?.encoder ? `(${stream.encoder.replace('h264_', '').replace('qsv', 'Quick Sync').replace('mf', 'Media Foundation')})` : ''].filter(Boolean).join(' · ') : 'Opening…'}
          </div>
        </div>
        {(full || !embedded) && <button onClick={toggleMore} className={`${btn} ${moreOpen ? 'bg-white/15' : ''}`} aria-label="More like this" aria-expanded={moreOpen}
          title="More like this: the same people, labels or similar names (I)" data-testid="more-button"><Icon name="info" /></button>}
        <button onClick={onClose} className={btn} aria-label="Close player" title="Close"><Icon name="x" /></button>
      </div>

      {/* picture */}
      <div className="flex-1 min-h-0 relative flex items-center justify-center" onClick={() => { if (mini) return; if (menu) setMenu(null); else togglePlay(); }} onDoubleClick={() => { if (mini) onMiniBack?.(); else toggleFull(); }}>
        {stream && (
          // crossOrigin: Clear view (PIX-9) reads the picture into WebGL, which needs it marked as shareable (the
          // clearup:// answers say so).
          <video ref={video} key={stream.url} src={stream.url} crossOrigin="anonymous" autoPlay={wantPlay && resume === null} className="max-w-full max-h-full w-full h-full object-contain" data-testid="player-video"
            onTimeUpdate={() => { catchUp(); setNow(pendingSeek.current ?? timeNow()); if (pendingSeek.current === null) { lastTime.current = timeNow(); savePos(); } }}
            onPlay={() => { if (pendingSeek.current === null || wantPlayRef.current) setPaused(false); void api.player.playing(true); window.dispatchEvent(new CustomEvent(PLAY_EVENT, { detail: id })); }}
            onPause={() => { setPaused(true); if (pendingSeek.current === null) savePos(true); void api.player.playing(false); }}
            onWaiting={() => setWaiting(true)} onPlaying={() => setWaiting(false)} onCanPlay={() => setWaiting(false)}
            onLoadedMetadata={onLoaded} onProgress={catchUp} onError={() => void onMediaError()}
            onEnded={() => {
              savePos(true);
              // 1.2.3 (PIX-8): stopped well before its length: the rest is missing or broken. Say so here instead of
              // going on to the next video (which looked like the video being skipped).
              const at = timeNow();
              if (duration && duration - at > 5) { setPaused(true); fail('The video stopped before its end.', { reached: at, duration }); return; }
              if (next >= 0) onIndex(next); else setPaused(true);
            }} />
        )}
        {stream && clearOn && !error && <ClearView video={video} streamKey={stream.url} amount={clearAmount} onFail={() => setClearFailed(true)} />}
        {skipping && <div className="absolute inset-0 bg-black" />}
        {!stream && !error && thumb && <img src={thumb} alt="" className="max-h-[40vh] opacity-40" />}
        {(waiting || skipping || !stream) && !error && resume === null && (
          <div className="absolute h-10 w-10 rounded-full border-2 border-white/70 border-t-transparent animate-spin" aria-label="Loading" />
        )}
        {error && (problem && !mini
          ? <ProblemCard problem={problem} fixing={fixing} canRepair={!src.startsWith('attic:')} onRetry={retry} onShow={showFile} onRepair={() => void repairIt()} />
          : <div className="absolute max-w-md text-center text-sm bg-black/70 rounded-lg px-4 py-3 whitespace-pre-line" role="alert">{problem?.title ?? error}</div>)}
        {cue && !mini && (
          <div className={`absolute inset-x-0 flex justify-center pointer-events-none px-8 transition-all ${idle ? 'bottom-10' : 'bottom-28'}`}>
            <div className="bg-black/70 rounded px-3 py-1 text-center text-[clamp(16px,2.4vw,30px)] leading-snug whitespace-pre-line" data-testid="player-subtitle">{cue.text}</div>
          </div>
        )}
        {/* 1.0.6: big middle controls, only while paused */}
        {paused && !mini && stream && !error && resume === null && !skipping && (
          <div className="absolute inset-0 flex items-center justify-center gap-4 sm:gap-6 pointer-events-none" data-testid="center-controls">
            <CenterButton label="Previous video" title="Previous video (P)" size="md" disabled={prev < 0} onClick={() => prev >= 0 && onIndex(prev)}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h2v14H6zM20 5v14L9 12z" /></svg>
            </CenterButton>
            <CenterButton label="Back 10 seconds" title="Back 10 s (J)" size="sm" onClick={() => void seekTo(timeNow() - 10)}><span className="text-sm font-semibold">−10</span></CenterButton>
            <CenterButton label="Play" title="Play (Space)" size="lg" onClick={togglePlay}>
              <svg width="38" height="38" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
            </CenterButton>
            <CenterButton label="Forward 10 seconds" title="Forward 10 s (L)" size="sm" onClick={() => void seekTo(timeNow() + 10)}><span className="text-sm font-semibold">+10</span></CenterButton>
            <CenterButton label="Next video" title="Next video (N)" size="md" disabled={next < 0} onClick={() => next >= 0 && onIndex(next)}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 5h2v14h-2zM4 5v14l11-7z" /></svg>
            </CenterButton>
          </div>
        )}
        {resumedAt !== null && !mini && (
          <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 rounded-full bg-black/75 backdrop-blur px-4 h-10 text-sm shadow-lg" onClick={e => e.stopPropagation()}
            role="status" data-testid="resumed">
            <span>Resumed at {fmtClock(resumedAt)}</span>
            <button className="h-7 px-3 rounded-full bg-white/15 hover:bg-white/25" onClick={() => { setResumedAt(null); void seekTo(0, true); }}>Start over</button>
          </div>
        )}
      </div>

      {/* Labels and stars beside the video: the window player, and (1.0.6) full screen again, where it fades with the
          controls. The watch page shows them under the video instead. */}
      {moreOpen && !mini && (!embedded || full) && (
        <MoreLikeThis items={items} index={index} infos={infos} onIndex={onIndex} onClose={() => setMoreOpen(false)} faded={idle} onWake={wake} />
      )}
      {tagsOpen && !mini && !moreOpen && (!embedded || full) && (
        <div className={`absolute z-20 top-16 right-3 w-80 max-h-[calc(100%-11rem)] overflow-y-auto rounded-2xl bg-black/75 backdrop-blur border border-white/10 p-4 space-y-4 transition-opacity ${idle ? 'opacity-0 pointer-events-none' : ''}`}
          onClick={e => e.stopPropagation()} onKeyDown={wake} onMouseMove={wake} aria-label="Labels and stars panel" data-tags-panel>
          <div className="flex items-center text-sm font-medium">Labels & stars
            <button className="ml-auto text-white/60 hover:text-white" onClick={() => setTagsOpen(false)} aria-label="Close labels panel"><Icon name="x" size={15} /></button>
          </div>
          <TagEditor items={[item]} dark />
          <div className="text-xs text-white/50 space-y-0.5 border-t border-white/10 pt-3 break-all">
            <div>{item.path}</div>
            {info && <div>{[info.width ? `${info.width}×${info.height}` : '', info.videoCodec.toUpperCase(), fmtClock(info.duration)].filter(Boolean).join(' · ')}</div>}
          </div>
        </div>
      )}

      {/* controls (PLAY-02) */}
      <div className={`${mini ? 'hidden' : ''} absolute bottom-0 inset-x-0 z-10 px-4 pb-3 pt-10 bg-gradient-to-t from-black/85 to-transparent transition-opacity ${idle ? 'opacity-0' : ''}`}>
        <div className="relative h-5 flex items-center cursor-pointer group" onMouseMove={onBarMove} onMouseLeave={() => setHover(null)} onClick={onBarClick}
          role="slider" aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(now)} data-testid="player-seek">
          <div className="w-full h-1 group-hover:h-1.5 rounded-full bg-white/25 relative transition-all">
            <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${pct}%` }} />
          </div>
          <div className="absolute h-3.5 w-3.5 rounded-full bg-white shadow -translate-x-1/2" style={{ left: `${pct}%` }} />
          {hover && (
            <div className="absolute bottom-6 -translate-x-1/2 flex flex-col items-center gap-1 pointer-events-none" style={{ left: hover.x }}>
              {hover.img ? <img src={hover.img} alt="" className="w-48 rounded border border-white/30 bg-black" data-testid="player-preview" />
                : <div className="w-48 h-27 aspect-video rounded border border-white/20 bg-black/70" />}
              <span className="text-xs bg-black/80 rounded px-1.5">{fmtClock(hover.t)}</span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-1 mt-1">
          <button className={btn} onClick={() => prev >= 0 && onIndex(prev)} disabled={prev < 0} aria-label="Previous video" title="Previous video (P)"><Icon name="back" /></button>
          <button className={btn} onClick={togglePlay} aria-label={paused ? 'Play' : 'Pause'} title="Play/pause (Space)">
            {paused ? <Icon name="play" /> : <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>}
          </button>
          <button className={btn} onClick={() => next >= 0 && onIndex(next)} disabled={next < 0} aria-label="Next video" title="Next video (N)"><Icon name="forward" /></button>
          <button className={btn} onClick={() => void seekTo(timeNow() - 10)} aria-label="Back 10 seconds" title="Back 10 s (J)">−10</button>
          <button className={btn} onClick={() => void seekTo(timeNow() + 10)} aria-label="Forward 10 seconds" title="Forward 10 s (L)">+10</button>
          <span className="text-sm tabular-nums px-2 text-white/90" data-testid="player-time">{fmtClock(now)} / {fmtClock(duration)}</span>
          <div className="flex-1" />
          <button className={btn} onClick={() => setMuted(!muted)} aria-label={muted ? 'Unmute' : 'Mute'} title="Mute (M)">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 9h4l5-4v14l-5-4H4z" />{muted || volume === 0 ? <path d="m17 9 5 6m0-6-5 6" /> : <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />}
            </svg>
          </button>
          <input type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} aria-label="Volume" className="w-24"
            onChange={e => { setVolume(Number(e.target.value)); setMuted(false); }} />
          <Menu open={menu === 'speed'} onToggle={() => setMenu(menu === 'speed' ? null : 'speed')} label={`${speed}×`} title="Speed">
            {SPEEDS.map(s => <MenuItem key={s} on={s === speed} onClick={() => { setSpeed(s); setMenu(null); }}>{s === 1 ? 'Normal' : `${s}×`}</MenuItem>)}
          </Menu>
          {info && info.audio.length > 1 && (
            <Menu open={menu === 'audio'} onToggle={() => setMenu(menu === 'audio' ? null : 'audio')} label="Audio" title="Sound track">
              {info.audio.map(a => (
                <MenuItem key={a.index} on={a.index === audio} onClick={() => void chooseAudio(a.index)}>
                  {[a.title, a.language].filter(Boolean).join(' · ') || `Track ${a.index + 1}`} <span className="text-white/50 text-xs ml-1">{a.codec.toUpperCase()} {a.channels > 2 ? `${a.channels}ch` : ''}</span>
                </MenuItem>
              ))}
            </Menu>
          )}
          <Menu open={menu === 'subs'} onToggle={() => setMenu(menu === 'subs' ? null : 'subs')} label={subId ? 'CC ●' : 'CC'} title="Subtitles">
            <MenuItem on={!subId} onClick={() => void chooseSubs(null)}>Off</MenuItem>
            {subs.map(s => (
              <MenuItem key={s.id} on={s.id === subId} disabled={!s.text} onClick={() => void chooseSubs(s.id)}
                title={s.text ? undefined : 'Picture subtitles (DVD/Blu-ray) are not supported yet'}>
                {s.label} {s.source === 'file' && <span className="text-white/50 text-xs ml-1">file</span>}
              </MenuItem>
            ))}
            <MenuItem onClick={() => void loadSubFile()}>Load subtitle file…</MenuItem>
          </Menu>
          {(!embedded || full) && (
            <button className={`${btn} ${tagsOpen ? 'bg-white/15' : ''}`} onClick={() => { setTagsOpen(!tagsOpen); setMoreOpen(false); }} aria-label="Labels and stars" aria-expanded={tagsOpen} title="Labels and stars (S); 1–5 sets stars">
              <span className="text-[#f5b301]">★</span>Labels
            </button>
          )}
          {/* 1.2.3 (PIX-9): Clear view */}
          {stream && !clearFailed && (
            <button className={`${btn} ${clearOn ? 'bg-white/15 text-white' : 'text-white/80'}`} onClick={() => setClearChoice({ for: item.path, on: !clearOn })}
              aria-pressed={clearOn} aria-label="Clear view" data-testid="clear-button"
              title={`Clear view: sharpens a soft, low-quality picture while it plays (the file is not changed). ${lite.on ? 'In Saver mode it stays off until you turn it on.' : autoClear ? 'On by itself for this video (360p or less).' : 'Comes on by itself for 360p or less.'} (C)`}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />{clearOn && <path d="M19 3l.6 1.4L21 5l-1.4.6L19 7l-.6-1.4L17 5l1.4-.6z" fill="currentColor" stroke="none" />}
              </svg>
              <span className="text-xs">Clear</span>
            </button>
          )}
          <button className={btn} onClick={toggleFull} aria-label={full ? 'Exit full screen' : 'Full screen'} title="Full screen (F)"><Icon name="fit" /></button>
        </div>
      </div>
    </div>
  );
}

/** 1.2.1: the small player's own controls, shown on hover (and while paused): back to the video, close, play/pause, next. */
function MiniControls({ name, paused, pct, time, onToggle, onBack, onClose, onNext }: { name: string; paused: boolean; pct: number; time: string; onToggle: () => void; onBack: () => void; onClose: () => void; onNext?: () => void }) {
  const b = 'h-8 w-8 rounded-full bg-black/60 hover:bg-black/85 flex items-center justify-center';
  return (
    <div className={`absolute inset-0 z-20 flex flex-col justify-between transition-opacity ${paused ? 'opacity-100' : 'opacity-0 group-hover/mini:opacity-100 focus-within:opacity-100'}`} data-testid="mini-controls" onDoubleClick={e => { if (!(e.target as HTMLElement).closest("button")) onBack(); }}>
      <div className="flex items-center gap-1.5 p-2 bg-gradient-to-b from-black/75 to-transparent">
        <span className="flex-1 min-w-0 truncate text-xs font-medium" title={name}>{name}</span>
        <button data-nodrag className={b} onClick={e => { e.stopPropagation(); onBack(); }} aria-label="Back to the video" title="Back to the video">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></svg>
        </button>
        <button data-nodrag className={b} onClick={e => { e.stopPropagation(); onClose(); }} aria-label="Close the small player" title="Close (pauses the video)"><Icon name="x" size={15} /></button>
      </div>
      <div className="flex items-center justify-center gap-3">
        <button data-nodrag className="h-12 w-12 rounded-full bg-black/60 hover:bg-black/85 flex items-center justify-center" onClick={e => { e.stopPropagation(); onToggle(); }} aria-label={paused ? 'Play' : 'Pause'}>
          {paused ? <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
            : <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>}
        </button>
        {onNext && <button data-nodrag className={b} onClick={e => { e.stopPropagation(); onNext(); }} aria-label="Next video" title="Next video">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 5h2v14h-2zM4 5v14l11-7z" /></svg>
        </button>}
      </div>
      <div className="px-2.5 pb-2 bg-gradient-to-t from-black/75 to-transparent">
        <div className="text-[11px] tabular-nums text-white/85 mb-1">{time}</div>
        <div className="h-1 rounded-full bg-white/25"><div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} /></div>
      </div>
    </div>
  );
}

/** 1.2.3 (PIX-8): why the video will not play, in words, what FFmpeg or the player said, and what can be done. */
function ProblemCard({ problem, fixing, canRepair, onRetry, onShow, onRepair }: { problem: PlayProblem; fixing: boolean; canRepair: boolean; onRetry: () => void; onShow: () => void; onRepair: () => void }) {
  const [copied, setCopied] = useState(false);
  const fixes = problem.fixes.filter(f => f !== 'repair' || canRepair);
  const b = 'h-9 px-3.5 rounded-lg text-sm font-medium disabled:opacity-50';
  return (
    <div className="absolute z-20 w-[min(34rem,calc(100%-2rem))] rounded-2xl bg-[#15171c]/95 backdrop-blur border border-white/10 shadow-2xl p-5 text-left space-y-3"
      role="alert" data-testid="play-problem" data-kind={problem.kind} onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 h-8 w-8 shrink-0 rounded-full bg-amber-500/15 text-amber-300 flex items-center justify-center"><Icon name="alert" size={17} /></span>
        <div className="min-w-0 space-y-1">
          <h3 className="text-base font-semibold" data-testid="play-problem-title">{problem.title}</h3>
          <p className="text-sm text-white/75 leading-relaxed" data-testid="play-problem-detail">{problem.detail}</p>
        </div>
      </div>
      {problem.technical && (
        <div className="relative">
          <pre className="text-[11.5px] leading-snug text-white/70 bg-black/50 border border-white/10 rounded-lg p-2.5 pr-16 max-h-32 overflow-auto whitespace-pre-wrap break-all select-text" data-testid="play-problem-technical">{problem.technical}</pre>
          <button className="absolute top-1.5 right-1.5 h-6 px-2 rounded bg-white/10 hover:bg-white/20 text-[11px]" onClick={() => { void navigator.clipboard.writeText(`${problem.title}\n${problem.technical}`); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      )}
      {fixing ? (
        <div className="flex items-center gap-2.5 text-sm text-white/80" data-testid="play-problem-fixing">
          <span className="h-4 w-4 rounded-full border-2 border-white/70 border-t-transparent animate-spin" />
          Making a repaired copy next to the original… a long video can take a few minutes. The original is not changed.
        </div>
      ) : fixes.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {fixes.map(f => f === 'repair'
            ? <button key={f} className={`${b} bg-accent text-white hover:brightness-110`} onClick={onRepair} data-fix="repair" title="Saves a fixed copy beside the original (“… (repaired).mp4”) and plays it">Repair a copy</button>
            : f === 'retry'
              ? <button key={f} className={`${b} bg-white/10 hover:bg-white/20`} onClick={onRetry} data-fix="retry">Try again</button>
              : <button key={f} className={`${b} bg-white/10 hover:bg-white/20`} onClick={onShow} data-fix="show">{problem.kind === 'missing' ? 'Open its folder' : 'Show in folder'}</button>)}
        </div>
      )}
    </div>
  );
}

/** A round button over the middle of the picture (paused). Clicks don't reach the picture (which plays/pauses). */
function CenterButton({ label, title, size, disabled, onClick, children }: { label: string; title: string; size: 'sm' | 'md' | 'lg'; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  const px = size === 'lg' ? 'h-20 w-20' : size === 'md' ? 'h-14 w-14' : 'h-11 w-11';
  return (
    <button type="button" aria-label={label} title={title} disabled={disabled} data-center={label}
      onClick={e => { e.stopPropagation(); onClick(); }} onDoubleClick={e => e.stopPropagation()}
      className={`${px} pointer-events-auto rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-sm border border-white/15 flex items-center justify-center text-white shadow-lg transition disabled:opacity-30 disabled:cursor-default`}>
      {children}
    </button>
  );
}

function Menu({ open, onToggle, label, title, children }: { open: boolean; onToggle: () => void; label: string; title: string; children: ReactNode }) {
  return (
    <div className="relative">
      <button className="h-9 px-2.5 rounded-lg hover:bg-white/15 text-sm font-medium" onClick={e => { e.stopPropagation(); onToggle(); }} aria-expanded={open} aria-label={title} title={title}>{label}</button>
      {open && (
        <div className="absolute bottom-11 right-0 min-w-44 max-h-72 overflow-y-auto rounded-xl bg-[#1b1d22] border border-white/10 shadow-2xl py-1" role="menu" data-origin="bottom-right" onClick={e => e.stopPropagation()}>
          <div className="px-3 py-1 text-[11px] text-white/50">{title}</div>
          {children}
        </div>
      )}
    </div>
  );
}

function MenuItem({ on, disabled, title, onClick, children }: { on?: boolean; disabled?: boolean; title?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button role="menuitemradio" aria-checked={!!on} disabled={disabled} title={title} onClick={onClick}
      className="w-full text-left flex items-center gap-2 px-3 h-8 text-sm hover:bg-white/10 disabled:opacity-40 whitespace-nowrap">
      <span className="w-4">{on ? '✓' : ''}</span>{children}
    </button>
  );
}
