// 1.2.2 (PIX-2): the Home slideshow. Photos from the watched folders, one after another with a slow drift and a cross
// fade, only while Home is open (it is not mounted elsewhere) and the window is on screen. A small menu narrows it to a
// label, starred photos or one folder (remembered); hidden items never show. A click opens the photo's folder.
import { useEffect, useRef, useState } from 'react';
import type { LabelInfo, MediaEntry, SlideFilter } from '@shared/types';
import { api } from '../api';
import { useLite } from '../lite';
import { Icon } from './ui';

const KEY = 'home.slides';
const EVERY = 6000;
const load = (): SlideFilter => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as SlideFilter; } catch { return {}; } };
/** 1.2.4 (PIX-12): a screen-sized copy, not the full-size original (the original only if the copy cannot be made). */
const urls = new Map<string, Promise<string>>();
const slideUrl = (e: MediaEntry): Promise<string> => {
  const k = `${e.path}|${e.mtime}`;
  if (urls.size > 600) urls.clear();
  if (!urls.has(k)) urls.set(k, api.slide(e.path).catch(() => `clearup://img/${encodeURIComponent(e.path)}`));
  return urls.get(k)!;
};

export function Slideshow({ onOpenFolder, className = '', rounded = 'rounded-2xl' }: { onOpenFolder: (path: string) => void; className?: string; rounded?: string }) {
  const [filter, setFilter] = useState<SlideFilter>(load);
  const [list, setList] = useState<MediaEntry[] | null>(null);
  const [at, setAt] = useState(0);
  // 1.2.4 (PIX-11): in Saver mode the photo stays still until you press play (or go to the next one yourself).
  const { on: saver } = useLite();
  const [choice, setChoice] = useState<{ saver: boolean; paused: boolean } | null>(null);
  const paused = choice?.saver === saver ? choice.paused : saver;
  const setPaused = (p: boolean) => setChoice({ saver, paused: p });
  const [menu, setMenu] = useState(false);
  const [layers, setLayers] = useState<{ key: number; path: string; url: string }[]>([]);
  const n = useRef(0);
  // The menu's labels, read fresh each time it opens (with how many items each has).
  const [labels, setLabels] = useState<LabelInfo[]>([]);
  const readLabels = () => void api.tags.labels().then(setLabels).catch(() => {});
  useEffect(readLabels, []);

  useEffect(() => {
    let live = true;
    setList(null);
    api.slides(filter).then(l => { if (live) { setList(l); setAt(0); } }).catch(() => live && setList([]));
    try { localStorage.setItem(KEY, JSON.stringify(filter)); } catch { /* private mode */ }
    return () => { live = false; };
  }, [filter]);

  // Next photo every few seconds, while on screen and not paused; the next one is loaded first.
  useEffect(() => {
    if (!list?.length || paused) return;
    let t = 0;
    const tick = () => {
      if (document.hidden) { t = window.setTimeout(tick, 1000); return; }
      const next = (at + 1) % list.length;
      void slideUrl(list[next]).then(u => {
        if (!live) return;
        const pre = new Image();
        pre.onload = pre.onerror = () => { if (live) setAt(next); };
        pre.src = u;
      });
    };
    let live = true;
    t = window.setTimeout(tick, EVERY);
    return () => { live = false; clearTimeout(t); };
  }, [list, at, paused]);

  // Two layers cross-fade: the new one on top fades in, the old one leaves after.
  const cur = list?.[at];
  useEffect(() => {
    if (!cur) { setLayers([]); return; }
    let live = true;
    void slideUrl(cur).then(url => { if (live) setLayers(l => [...l.slice(-1), { key: ++n.current, path: cur.path, url }]); });
    return () => { live = false; };
  }, [cur]);

  const go = (d: number) => list?.length && setAt(a => (a + d + list.length) % list.length);
  const chosenLabel = labels.find(l => l.id === filter.label);
  const what = chosenLabel ? `Label: ${chosenLabel.name}` : filter.minStars ? `${filter.minStars}+ stars` : filter.folder ? filter.folder.split(/[\\/]/).pop() : 'All photos, random';
  const pickFolder = async () => { setMenu(false); const f = await api.openFolder('Show photos from this folder'); if (f) setFilter({ folder: f }); };

  return (
    <section className={`relative overflow-hidden bg-black text-white min-h-[220px] ${rounded} ${className}`} data-testid="home-slideshow" data-still={paused || undefined} aria-roledescription="slideshow" aria-label="Slideshow">
      {layers.map((l, i) => (
        <button key={l.key} className="absolute inset-0 w-full h-full ph-slide" data-slide={l.path.split(/[\\/]/).pop()} data-current={i === layers.length - 1 || undefined}
          onClick={() => onOpenFolder(l.path)} title="Open its folder in the Library" tabIndex={i === layers.length - 1 ? 0 : -1}>
          <img src={l.url} alt="" draggable={false} className={`w-full h-full object-cover ${paused && saver ? '' : 'ph-kenburns'}`} style={{ animationDuration: `${EVERY + 1500}ms`, animationPlayState: paused ? 'paused' : 'running' }} />
        </button>
      ))}
      {list && !list.length && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-white/70 px-6 text-center bg-gradient-to-br from-[#1b1c37] to-[#0b0c1b]">
          <Icon name="image" size={28} />
          {filter.label || filter.minStars || filter.folder ? 'No photos match. Choose something else in the slideshow menu.' : 'Add a folder in Library or Videos and its photos play here.'}
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 p-3 flex items-end gap-2 bg-gradient-to-t from-black/70 via-black/25 to-transparent pointer-events-none">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-white/70">Slideshow</div>
          <div className="text-sm font-medium truncate" data-testid="slideshow-caption">{cur ? cur.name : what}</div>
        </div>
        <div className="flex items-center gap-1 pointer-events-auto">
          <button className="h-8 w-8 rounded-full bg-black/45 hover:bg-black/70 flex items-center justify-center" onClick={() => go(-1)} aria-label="Previous photo"><Icon name="back" size={15} /></button>
          <button className="h-8 w-8 rounded-full bg-black/45 hover:bg-black/70 flex items-center justify-center" onClick={() => setPaused(!paused)} aria-label={paused ? 'Play slideshow' : 'Pause slideshow'}>
            <Icon name={paused ? 'play' : 'pause'} size={14} />
          </button>
          <button className="h-8 w-8 rounded-full bg-black/45 hover:bg-black/70 flex items-center justify-center" onClick={() => go(1)} aria-label="Next photo"><Icon name="forward" size={15} /></button>
          <div className="relative">
            <button className="h-8 px-3 rounded-full bg-black/45 hover:bg-black/70 text-xs font-medium flex items-center gap-1.5 max-w-[180px]" onClick={() => { if (!menu) readLabels(); setMenu(m => !m); }} aria-expanded={menu} aria-label="Choose which photos" data-testid="slideshow-filter">
              <Icon name="tag" size={13} /><span className="truncate">{what}</span>
            </button>
            {menu && (
              <div role="menu" data-origin="bottom-right" aria-label="Which photos" className="absolute right-0 bottom-10 z-20 w-60 max-h-72 overflow-y-auto rounded-xl bg-[#17181f] border border-white/10 shadow-2xl py-1 text-sm">
                <Item on={!filter.label && !filter.minStars && !filter.folder} onClick={() => { setMenu(false); setFilter({}); }}>All photos, random</Item>
                <Item on={filter.minStars === 3} onClick={() => { setMenu(false); setFilter({ minStars: 3 }); }}>Starred (3 stars or more)</Item>
                <Item on={!!filter.folder} onClick={() => void pickFolder()}>A folder…</Item>
                {labels.some(l => !l.hidden) && <div className="px-3 pt-2 pb-1 text-[11px] text-white/50">Labels</div>}
                {labels.filter(l => !l.hidden).map(l => <Item key={l.id} on={filter.label === l.id} onClick={() => { setMenu(false); setFilter({ label: l.id }); }}>{l.name}{l.count > 0 && <span className="ml-auto text-white/45 text-xs">{l.count}</span>}</Item>)}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function Item({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button role="menuitemradio" aria-checked={on} onClick={onClick} className="w-full flex items-center gap-2 px-3 h-8 text-left hover:bg-white/10"><span className="w-4" aria-hidden="true" data-tick>{on ? '✓' : ''}</span>{children}</button>;
}
