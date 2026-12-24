// 1.0.5: the Library's watch page, like a video site: the video large, its details (stars and labels editable)
// underneath, and "Up next" on the right with the other videos of the folder, view or playlist. Theatre makes the
// video wider and moves Up next below it; Full screen is the player's own. The player is the usual one
// (components/Player.tsx, embedded), so formats, subtitles, sound tracks, resume and shortcuts all work the same.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { MediaEntry, MediaInfo } from '@shared/types';
import { fmtBytes, fmtClock } from '../api';
import { Player } from './Player';
import { VideoPeople } from './VideoPeople';
import { Stars, TagEditor } from './Tags';
import { Button, Icon } from './ui';
import * as T from '../tags';
import * as P from '../positions';
import { appSettings, useLite } from '../lite';
import { MiniFrame } from './MiniPlayer';
import { SwipeRow } from './craft';
import { PortfolioPanel } from './PortfolioPanel';
import { Recommended } from './Recommended';
import { SETTINGS_EVENT } from '../background';
import { api } from '../api';

const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

const GAP = 4, EXTRA = 6;          // Up next: space between rows, rows drawn above and below the ones in view

/**
 * 1.2.5 (PIX-16): which rows of a long list are in view (plus a few around them). All rows have one height, measured on
 * a drawn one. `scroller` is what scrolls: the list itself, or in Theatre the whole page, with the list further down.
 */
function useRowsInView(count: number, scroller: RefObject<HTMLElement | null>, box: RefObject<HTMLElement | null>, layout: unknown) {
  const [view, setView] = useState({ from: 0, to: Math.min(count, 20), pitch: 97 });
  useLayoutEffect(() => {
    const s = scroller.current, b = box.current;
    if (!s || !b) return;
    const measure = () => {
      if (!s.clientHeight) return;      // another tab is open
      const h = b.querySelector<HTMLElement>('[data-row]')?.offsetHeight;
      const top = s.getBoundingClientRect().top - b.getBoundingClientRect().top;
      setView(v => {
        const pitch = h ? h + GAP : v.pitch;
        const from = Math.min(Math.max(0, Math.floor(top / pitch) - EXTRA), Math.max(0, count - 1));
        const to = Math.min(count, Math.max(from + 1, Math.ceil((top + s.clientHeight) / pitch) + EXTRA));
        return v.from === from && v.to === to && v.pitch === pitch ? v : { from, to, pitch };
      });
    };
    measure();
    s.addEventListener('scroll', measure, { passive: true });
    const ro = new ResizeObserver(measure);
    ro.observe(s);
    for (const c of s.children) ro.observe(c);      // Theatre: what is above the list grew or shrank
    return () => { s.removeEventListener('scroll', measure); ro.disconnect(); };
  }, [count, scroller, box, layout]);
  return view;
}

interface Props {
  items: MediaEntry[];               // the videos to choose from (folder, view or playlist), in order
  index: number;                     // the one playing
  infos: Map<string, MediaInfo>;     // thumbnails and lengths already loaded
  title: string;                     // where they come from: the folder name, a playlist…
  active: boolean;                   // this tab and the Library are on screen
  playlist?: string;
  onIndex: (i: number) => void;
  onClose: () => void;               // back to the folder
  onReturn?: () => void;             // 1.2.1: show this page again (the small player's "Back to the video")
}

export function WatchPage({ items, index, infos, title, active, playlist, onIndex, onClose, onReturn }: Props) {
  // 1.2.1: going to another tab while the video plays moves the player into the small player (MiniPlayer.tsx). The
  // player lives in its own element (host), moved between its place here and the small player, so it never restarts.
  const [host] = useState(() => { const d = document.createElement('div'); d.style.cssText = 'width:100%;height:100%'; return d; });
  const slot = useRef<HTMLDivElement>(null);
  const miniInner = useRef<HTMLDivElement>(null);
  const playing = useRef(false);
  const onPlayingChange = useCallback((p: boolean) => { playing.current = p; }, []);
  const [mini, setMini] = useState(false);
  const [wasActive, setWasActive] = useState(active);
  if (active !== wasActive) {
    setWasActive(active);
    // eslint-disable-next-line react-hooks/refs
    setMini(!active && playing.current && appSettings()?.miniPlayer !== false);
  }
  useLayoutEffect(() => {
    const target = mini ? miniInner.current : slot.current;
    if (target && host.parentElement !== target) target.appendChild(host);
  }, [mini, host]);
  const closeMini = useCallback(() => { host.querySelector('video')?.pause(); setMini(false); }, [host]);
  // Read on every draw: useLite (below) re-draws when the settings change, here or in Settings.
  const pip = appSettings()?.pipOnMinimize ?? false;
  const setPip = async (on: boolean) => { const s = await api.setSettings({ pipOnMinimize: on }); window.dispatchEvent(new CustomEvent(SETTINGS_EVENT, { detail: s })); };

  const [theatre, setTheatreState] = useState(() => store.get('watch.theatre') === '1');
  const setTheatre = (t: boolean) => { setTheatreState(t); store.set('watch.theatre', t ? '1' : '0'); };
  const [, setTick] = useState(0);
  T.useTags();
  const lite = useLite();   // 1.1.2: Light mode / on battery: no face search by itself
  const item = items[index];
  const info = infos.get(item.path);
  const videos = useMemo(() => items.map((e, i) => ({ e, i })).filter(x => x.e.kind === 'video'), [items]);
  const list = useRef<HTMLDivElement>(null);
  const rowsBox = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const rows = useRowsInView(videos.length, theatre ? page : list, rowsBox, theatre);
  P.usePositions();
  useEffect(() => { P.want(videos.map(v => v.e.path)); void P.loadWatched(); }, [videos]);

  // Thumbnails and lengths for the rows in view (the folder's may not all be made yet).
  useEffect(() => {
    const want = videos.slice(rows.from, rows.to).map(v => v.e).filter(e => !infos.get(e.path)?.thumb);
    if (!want.length) return;
    let live = true;
    api.lib.thumbs(want.map(T.ref)).then(ready => { for (const i of ready) infos.set(i.path, i); if (live && ready.length) setTick(t => t + 1); }).catch(() => {});
    const off = api.onLibThumb(i => { if (want.some(w => w.path === i.path)) { infos.set(i.path, i); setTick(t => t + 1); } });
    void T.loadFor(want.map(T.ref));
    return () => { live = false; off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videos, rows.from, rows.to]);
  // The one playing stays in view in Up next. 1.0.13: only Up next's own list scrolls; scrollIntoView also scrolled the
  // page, so in Theatre (Up next below the video) the next video started off screen. There the page goes back up to it.
  // 1.2.5: worked out from its place in the list, as a row out of view is not drawn.
  const pos = videos.findIndex(v => v.i === index);
  useEffect(() => {
    if (theatre) { page.current?.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const box = list.current;
    if (!box || pos < 0) return;
    const top = pos * rows.pitch;
    if (top < box.scrollTop || top + rows.pitch > box.scrollTop + box.clientHeight) box.scrollTop = Math.max(0, top - 8);
  }, [pos, theatre, rows.pitch]);
  // T (theatre) when no text box has the keys.
  useEffect(() => {
    if (!active) return;
    const k = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.key === 't' || e.key === 'T') { setTheatre(!theatre); e.preventDefault(); }
      else if (e.key === 'Backspace') { onClose(); e.preventDefault(); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const folder = item.path.replace(/[\\/][^\\/]*$/, '');
  const upNext = (
    <div className="min-h-0 flex flex-col" aria-label="Up next" data-testid="up-next">
      <div className="flex items-center gap-2 px-1 pb-2">
        <span className="text-sm font-semibold">Up next</span>
        <span className="text-xs text-muted truncate">{title} · {pos + 1} of {videos.length}</span>
      </div>
      <div ref={list} data-testid="up-next-list" className={theatre ? '' : 'overflow-y-auto min-h-0 flex-1 pr-1'}>
        <div ref={rowsBox} className="relative" style={{ height: Math.max(0, videos.length * rows.pitch - GAP) }}>
        {videos.slice(rows.from, rows.to).map(({ e, i }, k) => {
          const inf = infos.get(e.path);
          const now = i === index;
          const stars = T.tagsOf(e.path)?.stars ?? 0;
          return (
            // 1.2.2 (PIX-4 swipe actions): drag a row left to mark it watched (or not).
            <div key={e.path} data-row className="absolute inset-x-0" style={{ top: (rows.from + k) * rows.pitch }}>
            <SwipeRow className="rounded-lg" action={P.isWatched(e.path) ? 'Not watched' : '✓ Watched'}
              onAction={() => void api.player.setWatched(e.path, !P.isWatched(e.path), inf?.duration ?? 0)}>
            <button onClick={() => onIndex(i)} data-up-next={e.name} data-now-playing={now || undefined}
              className={`w-full flex gap-2.5 p-1.5 rounded-lg text-left ${now ? 'bg-accent-soft' : 'bg-bg hover:bg-panel-2'}`} title={e.name}>
              <div className="relative w-36 shrink-0 aspect-video rounded-md overflow-hidden bg-panel-2 flex items-center justify-center" data-tilt>
                {inf?.thumb ? <img src={inf.thumb} alt="" className="w-full h-full object-cover" draggable={false} loading="lazy" /> : <Icon name="video" size={18} className="text-muted" />}
                {inf?.duration ? <span className="absolute bottom-1 right-1 text-[10px] px-1 rounded bg-black/75 text-white">{fmtClock(inf.duration)}</span> : null}
                {now && <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-white text-[11px] font-semibold">▶ Playing</span>}
                {!now && P.watched(e.path) !== null && <div className="absolute left-0 right-0 bottom-0 h-1 bg-white/25"><div className="h-full bg-[#ff2d2d]" style={{ width: `${P.watched(e.path)! * 100}%` }} /></div>}
              </div>
              <div className="min-w-0 py-0.5">
                <div className={`text-sm leading-snug line-clamp-2 break-words ${now ? 'text-accent font-medium' : ''}`}>{e.name}</div>
                <div className="text-xs text-muted mt-0.5">{fmtBytes(e.size)}{inf?.width ? ` · ${Math.min(inf.width, inf.height ?? inf.width)}p` : ''}{P.isWatched(e.path) ? ' · ✓ Watched' : ''}</div>
                {stars > 0 && <Stars value={stars} size={11} />}
              </div>
            </button>
            </SwipeRow>
            </div>
          );
        })}
        </div>
      </div>
    </div>
  );
  const about = (
    <div className="space-y-3 py-3" data-testid="watch-info">
      <h1 className="text-lg font-semibold break-words" data-testid="watch-title">{item.name}</h1>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
        <span>{fmtBytes(item.size)}</span>
        {info?.width ? <span>{info.width} × {info.height}</span> : null}
        {info?.duration ? <span>{fmtClock(info.duration)}</span> : null}
        <span>{new Date(item.mtime).toLocaleDateString(undefined, { dateStyle: 'medium' })}</span>
        <span className="truncate max-w-full" title={folder}>{folder}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {!item.path.startsWith('attic://') && <Button className="!h-8" variant="ghost" onClick={() => void api.showItem(item.path)}><Icon name="external" size={14} />Show in Explorer</Button>}
        <Button className="!h-8" variant="ghost" onClick={() => void api.copyText(item.path)}><Icon name="copy" size={14} />Copy path</Button>
      </div>
      <div className="rounded-xl border border-line bg-panel p-3" data-testid="watch-tags" aria-label="Labels and stars panel">
        <div className="text-xs font-semibold text-muted mb-2">Stars & labels</div>
        <TagEditor items={[item]} />
      </div>
    </div>
  );

  return (
    <div className="h-full flex flex-col min-h-0 bg-bg" data-testid="watch-page" data-theatre={theatre || undefined}>
      <div className="flex items-center gap-2 px-3 h-12 border-b border-line shrink-0">
        <Button className="!h-8" variant="ghost" onClick={onClose} title="Back to the folder (Esc)"><Icon name="back" size={16} />Back to {title}</Button>
        <div className="ml-auto flex items-center gap-1">
          <Button className="!h-8" variant={theatre ? 'primary' : 'ghost'} onClick={() => setTheatre(!theatre)} aria-pressed={theatre} title="Theatre: a wider video (T)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2" /></svg>
            {theatre ? 'Normal view' : 'Theatre'}
          </Button>
          <Button className="!h-8" variant={pip ? 'primary' : 'ghost'} onClick={() => void setPip(!pip)} aria-pressed={pip} data-testid="pip-toggle"
            title={pip ? 'On: minimising PixHaven keeps the video playing in a small window on the desktop' : 'Off: minimising PixHaven leaves the video in here. Switch on to keep watching in a small window on the desktop'}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2" /><rect x="12" y="12" width="8" height="6" rx="1" fill="currentColor" /></svg>
            Small window when minimised
          </Button>
          <Button className="!h-8" variant="ghost" title="Full screen (F)"
            onClick={() => void document.querySelector<HTMLElement>('[data-testid=watch-page] [data-embedded]')?.requestFullscreen()}><Icon name="fit" size={15} />Full screen</Button>
        </div>
      </div>
      {/* The player keeps its place in the page in both layouts, so switching does not restart the video. Square corners:
          a rounded, clipped video cannot go straight to the graphics card's overlay and drops frames at 4K. */}
      <div ref={page} data-testid="watch-scroll" className={theatre ? 'flex-1 min-h-0 overflow-y-auto' : 'flex-1 min-h-0 flex gap-5 px-5 pt-4'}>
        <div className={theatre ? '' : 'flex-1 min-w-0 overflow-y-auto'}>
          <div className={theatre ? 'bg-black w-full h-[min(72vh,56.25vw)]' : 'w-full aspect-video max-h-[calc(100vh-15rem)] bg-black'}>
            <div ref={slot} className="w-full h-full">
              {mini && <div className="w-full h-full flex items-center justify-center text-sm text-white/60" data-testid="mini-placeholder">Playing in the small player</div>}
            </div>
            {createPortal(<Player embedded active={active} mini={mini} items={items} index={index} infos={infos} onIndex={onIndex} onClose={onClose} playlist={playlist}
              onPlayingChange={onPlayingChange} onMiniClose={closeMini} onMiniBack={() => onReturn?.()} />, host)}
            {mini && <MiniFrame inner={miniInner} title={item.name} />}
          </div>
          {theatre ? (
            <div className="flex gap-6 px-6 max-w-[1400px] mx-auto">
              {/* 1.2.2: People Portfolio (PIX-5) above "People in this video", and the recommendations (PIX-6) under them */}
              <div className="flex-1 min-w-0">{about}<PortfolioPanel item={item} />{!lite.off('people') && <div className="pb-2"><VideoPeople item={item} auto={!lite.battery} /></div>}
                <div className="pb-6"><Recommended items={items} index={index} infos={infos} onIndex={onIndex} /></div></div>
              <div className="w-[380px] shrink-0 py-3">{upNext}</div>
            </div>
          ) : <>{about}<PortfolioPanel item={item} /><div className="pb-6"><Recommended items={items} index={index} infos={infos} onIndex={onIndex} /></div></>}
        </div>
        {!theatre && <div className="w-[360px] shrink-0 min-h-0 flex flex-col pb-3">{upNext}</div>}
      </div>
    </div>
  );
}
