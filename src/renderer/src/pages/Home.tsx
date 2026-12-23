// 1.2.0 Home: a dashboard of the library — time spent in PixHaven, what was done with it, the photos and videos, the most
// used labels and the videos to carry on with — plus the quick actions, Saver mode and how PixHaven looks.
// 1.2.1: one layout per look (Settings → Appearance): Lumen (cards), Darkroom (big numbers and a contact sheet of the
// newest photos) and Studio (a totals strip, a wall of recent photos and a side column). Same facts, same test ids.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, fmtBytes, fmtClock } from '../api';
import { Button, Icon, Toggle } from '../components/ui';
import { liteOff } from '@shared/types';
import { ThemeSwitch } from '../components/ThemeSwitch';
import { BackgroundPicker } from '../components/BackgroundPicker';
import { LookPicker } from '../components/LookPicker';
import { Collapse, HoldButton, Odometer, Skeleton } from '../components/craft';
import { Slideshow } from '../components/Slideshow';
import { DashGrid, type DashCard } from '../components/DashGrid';
import { fromRects, tidyLayout } from '@shared/dash-layout';
import type { DashItem, Dashboard, HomeLayoutKind, MediaEntry, MediaInfo, RecentVideo, Settings } from '@shared/types';

interface Props {
  settings: Settings;
  onSettings: (s: Settings) => void;
  onUpscale: (paths: string[]) => void;
  onSort: (folder: string) => void;
  onTidy: (tab: 'dupes' | 'organize') => void;
  onLibrary: () => void;
  onPlay: (path: string) => void;
  onSettingsPage: () => void;   // Saver mode's choices
  onOpenFolder: (path: string) => void;   // 1.2.1: a recent photo: its folder in the Library
}

const num = (n: number) => n.toLocaleString();
/** 1 h 12 m, 45 m, 0 m */
export function fmtSpent(s: number): string {
  const m = Math.floor(s / 60), h = Math.floor(m / 60);
  return h ? `${h} h ${m % 60} m` : `${m} m`;
}
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function Home(props: Props) {
  const { settings, onSettings, onUpscale, onSort } = props;
  const [d, setD] = useState<Dashboard | null>(null);
  const off = (f: Parameters<typeof liteOff>[1]) => liteOff(settings, f);
  const lite = settings.lite ?? { on: false, keep: [] };
  const setLite = async (on: boolean) => onSettings(await api.setSettings({ lite: { ...lite, on } }));
  useEffect(() => {
    const read = () => void api.dashboard().then(setD).catch(() => {});
    read();
    const t = setInterval(read, 60_000);   // the time card keeps up while Home is open
    const offs = [api.onWatchChanged(read), api.onTagsFromFiles(read), api.onPrivacy(read)];
    return () => { clearInterval(t); offs.forEach(o => o()); };
  }, []);

  const pickUpscale = async () => { const p = await api.openImages(); if (p.length) onUpscale(p); };
  const pickSort = async () => { const f = await api.openFolder('Choose a folder of photos to sort'); if (f) onSort(f); };
  const look = settings.look ?? 'lumen';
  const shared: Shared = { d, off, pickUpscale, pickSort, lite, setLite };
  if (look === 'darkroom') return <DarkroomHome {...props} {...shared} />;
  if (look === 'studio') return <StudioHome {...props} {...shared} />;

  return <LumenHome {...props} {...shared} />;
}

// ---------------- 1.2.4 (PIX-18): cards where you want them ----------------
/** The arrangement of one layout: the look's own until "Customise" is pressed, then a grid that starts out the same. */
function useArrange({ settings, onSettings }: Props, kind: HomeLayoutKind, cards: DashCard[], pad = 0) {
  const area = useRef<HTMLDivElement>(null);
  const ids = cards.map(c => c.id);
  const saved = settings.homeLayout?.[kind];
  const [layout, setLayout] = useState<DashItem[] | null>(() => (saved ? tidyLayout(saved, ids) : null));
  const [editing, setEditing] = useState(false);
  const latest = useRef(settings); latest.current = settings;
  const waiting = useRef<DashItem[] | null>(null);
  const timer = useRef(0);
  const save = async (l: DashItem[] | null) => {
    const homeLayout = { ...latest.current.homeLayout };
    if (l) homeLayout[kind] = l; else delete homeLayout[kind];
    onSettings(await api.setSettings({ homeLayout }));
  };
  const flush = () => { clearTimeout(timer.current); const l = waiting.current; waiting.current = null; if (l) void save(l); };
  // Leaving Home while customising keeps the last change.
  const leave = useRef(flush); leave.current = flush;
  useEffect(() => () => leave.current(), []);
  const change = (l: DashItem[]) => {
    setLayout(l);
    waiting.current = l;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => leave.current(), 500);
  };
  const start = () => {
    const el = area.current;
    if (!layout && el) {
      // The grid starts from where the cards are now, so nothing jumps.
      for (const x of [el, ...el.querySelectorAll<HTMLElement>('*')]) if (x.scrollTop) x.scrollTop = 0;
      const o = el.getBoundingClientRect();
      const rects = ids.flatMap(id => {
        const c = el.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect();
        return c ? [{ id, left: c.left - o.left - pad, top: c.top - o.top, width: c.width, height: c.height + (cards.find(x => x.id === id)?.boxed ? 34 : 0) }] : [];
      });
      setLayout(tidyLayout(fromRects(rects, el.clientWidth - pad * 2), ids));
    }
    setEditing(true);
  };
  const done = () => { flush(); setEditing(false); };
  const reset = () => { clearTimeout(timer.current); waiting.current = null; setLayout(null); setEditing(false); void save(null); };
  const grid = layout && <DashGrid cards={cards} layout={layout} editing={editing} onChange={change} />;
  return { area, grid, editing, buttons: <ArrangeButtons {...{ editing, start, done, reset }} moved={!!layout} /> };
}

function ArrangeButtons({ editing, moved, start, done, reset }: { editing: boolean; moved: boolean; start: () => void; done: () => void; reset: () => void }) {
  if (!editing) return <Button variant="ghost" className="!h-9" onClick={start} data-testid="home-customise" title="Move and resize the cards on Home"><Icon name="grid" size={16} />Customise</Button>;
  return (
    <div className="flex items-center gap-2" data-testid="home-customising">
      {moved && <Button className="!h-9" onClick={reset} data-testid="home-reset" title="Back to this look's own layout">Reset layout</Button>}
      <Button className="!h-9" variant="primary" onClick={done} data-testid="home-done-customising">Done</Button>
    </div>
  );
}

// ---------------- Lumen ----------------
function LumenHome(props: Props & Shared) {
  const { d, off, pickUpscale, pickSort, onTidy, onLibrary, onPlay } = props;
  const lib = d?.library;
  const time = <TimeCard d={d} />;
  const library = (
    <Card title="Library" testid="home-library">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(74px,1fr))] gap-3 mt-3">
        <Stat value={lib ? num(lib.photos) : '–'} label="Photos" />
        <Stat value={lib ? num(lib.videos) : '–'} label="Videos" />
        <Stat value={lib ? num(lib.people) : '–'} label="People" />
        <Stat value={lib ? fmtBytes(lib.bytes || 0) : '–'} label="Storage" />
      </div>
      <div className="mt-5 h-2 rounded-full bg-panel-2 overflow-hidden" role="meter" aria-label="Videos watched" aria-valuemin={0} aria-valuemax={lib?.videos || 1} aria-valuenow={lib?.watched ?? 0}>
        <div className="h-full rounded-full bg-gradient-to-r from-accent to-[#6f6cf0]" style={{ width: `${lib && lib.videos ? Math.min(100, (lib.watched / lib.videos) * 100) : 0}%` }} />
      </div>
      <div className="flex justify-between text-xs text-muted mt-2 tabular">
        <span>{lib ? `${num(lib.watched)} video${lib.watched === 1 ? '' : 's'} watched` : ''}</span>
        <span>{lib ? `${num(Math.max(0, lib.videos - lib.watched))} not watched yet` : ''}</span>
      </div>
    </Card>
  );
  const doneCard = (
    <Card title="What you've done" aside={d?.since ? `since ${new Date(d.since).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}` : undefined} testid="home-done">
      <div className="grid grid-cols-3 gap-2 mt-3">
        <Tile n={d?.counts.upscaled} label="Upscaled" />
        <Tile n={d?.counts.generated} label="Generated" />
        <Tile n={d?.counts.converted} label="Videos made" title="Converted, edited or joined in the Video editor" />
        <Tile n={d?.counts.sorted} label="Sorted by person" title="Photos moved into a folder per person" />
        <Tile n={d ? d.counts.tidied + d.counts.dupesRemoved : undefined} label="Tidied up" title="Photos and videos sorted by date or place, or set aside as duplicates or blurry" />
        <Tile n={d?.counts.wallpapers} label="Wallpapers" />
      </div>
    </Card>
  );
  const recent = <Card title="Recently played" testid="home-recent"><RecentVideos onPlay={onPlay} /></Card>;
  const labels = <Card title="Top labels" aside="hidden labels left out" testid="home-labels"><TopLabels labels={d?.labels ?? null} /></Card>;
  const arrange = useArrange(props, 'lumen', [
    { id: 'home-time', name: 'Time in PixHaven', node: time }, { id: 'home-library', name: 'Library', node: library },
    { id: 'home-done', name: "What you've done", node: doneCard },
    { id: 'home-slideshow', name: 'Slideshow', node: <Slideshow onOpenFolder={props.onOpenFolder} /> },
    { id: 'home-recent', name: 'Recently played', node: recent }, { id: 'home-labels', name: 'Top labels', node: labels },
    ...saverAndLook(props),
  ]);
  return (
    <div className="h-full overflow-auto">
      <div className="max-w-[1320px] mx-auto px-8 py-7 space-y-5">
        <header className="flex items-end gap-4 flex-wrap">
          <div className="mr-auto">
            <h1 className="text-[32px] leading-tight font-bold">Your library at a glance</h1>
            <p className="text-muted mt-1" data-testid="home-summary">
              {!lib ? 'Counting your photos and videos…'
                : lib.photos + lib.videos === 0 ? 'Add a drive or folder in Videos or Library and your photos and videos show up here.'
                : `${num(lib.photos)} photo${lib.photos === 1 ? '' : 's'} and ${num(lib.videos)} video${lib.videos === 1 ? '' : 's'} in ${lib.drives} watched folder${lib.drives === 1 ? '' : 's'}. Everything stays on this computer.`}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {/* While customising they step aside, so the header keeps its height and the cards stay where they are. */}
            {!arrange.editing && <>
            {!off('upscale') && <Button variant="primary" className="!rounded-full !px-4" onClick={() => void pickUpscale()}><Icon name="sparkle" size={16} />Upscale images</Button>}
            {!off('sort') && <Button className="!rounded-full !px-4" onClick={() => void pickSort()}><Icon name="people" size={16} />Sort by person</Button>}
            {!off('tidy') && <Button className="!rounded-full !px-4" onClick={() => onTidy('dupes')} title="Find duplicates and blurry photos"><Icon name="broom" size={16} />Tidy up</Button>}
            <Button className="!rounded-full !px-4" onClick={onLibrary}><Icon name="library" size={16} />Open Library</Button>
            </>}
            {arrange.buttons}
          </div>
        </header>

        <div ref={arrange.area} className="space-y-5">
          {arrange.grid ?? (
            <>
              <div className="grid gap-4 grid-cols-1 lg:grid-cols-[290px_1fr_1fr]">
                {time}{library}{doneCard}
                {/* 1.2.2 (PIX-2) */}
                <Slideshow onOpenFolder={props.onOpenFolder} className="min-h-[260px]" />
                {recent}{labels}
              </div>
              <SaverAndLook {...props} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

interface Shared {
  d: Dashboard | null;
  off: (f: Parameters<typeof liteOff>[1]) => boolean;
  pickUpscale: () => Promise<void>;
  pickSort: () => Promise<void>;
  lite: NonNullable<Settings['lite']>;
  setLite: (on: boolean) => Promise<void>;
}

type BoxProps = Props & Shared & { flat?: boolean };
const boxOf = (flat?: boolean) => (flat ? 'rounded-xl border p-4' : 'rounded-2xl border p-5 shadow-[var(--glow)]');
const saverAndLook = (p: BoxProps): DashCard[] => [
  { id: 'lite-card', name: 'Saver mode', node: <SaverCard {...p} /> }, { id: 'home-appearance', name: 'Appearance', node: <LookCard {...p} /> },
];
/** Saver mode and Appearance, at the bottom of every layout. */
function SaverAndLook(p: BoxProps) {
  return <div className="grid gap-4 grid-cols-1 lg:grid-cols-2 items-start"><SaverCard {...p} /><LookCard {...p} /></div>;
}

/** 1.1.2 Saver mode (was "Light mode"): only what you chose in Settings runs, so PixHaven uses less of the computer. */
function SaverCard({ onSettingsPage, lite, setLite, flat }: BoxProps) {
  return (
      <div className={`${boxOf(flat)} flex items-center gap-4 ${lite.on ? 'border-accent/50 bg-accent-soft' : 'border-line bg-panel'}`} data-testid="lite-card">
        <div className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${lite.on ? 'bg-accent text-accent-fg' : 'bg-panel-2 text-muted'}`}><Icon name="leaf" size={20} /></div>
        <div className="flex-1 min-w-0">
          <div className="font-semibold">Saver mode {lite.on ? 'is on' : 'is off'}</div>
          <div className="text-sm text-muted">{lite.on
            ? `Only what you chose runs: ${lite.keep.length ? `${lite.keep.length} feature${lite.keep.length === 1 ? '' : 's'} besides browsing and playing` : 'browsing and playing only'}. The rest is switched off and uses nothing.`
            : 'Everything works. Switch it on to run only the features you choose, so PixHaven uses less of the computer.'}
            {' '}<button className="text-accent hover:underline" onClick={onSettingsPage}>Choose features</button></div>
        </div>
        <Toggle checked={lite.on} onChange={v => void setLite(v)} label="Saver mode" />
      </div>
  );
}
function LookCard({ settings, onSettings, flat }: BoxProps) {
  return (
      <div className={`${boxOf(flat)} border-line bg-panel space-y-4`} data-testid="home-appearance">
        <div className="flex items-center justify-between gap-3">
          <div className="font-semibold">Appearance</div>
          <ThemeSwitch settings={settings} onSettings={onSettings} />
        </div>
        <LookPicker settings={settings} onSettings={onSettings} compact />
        <BackgroundPicker settings={settings} compact />
      </div>
  );
}

const DONE: { key: (d: Dashboard) => number; label: string }[] = [
  { key: d => d.counts.upscaled, label: 'Images upscaled' },
  { key: d => d.counts.sorted, label: 'Photos sorted by person' },
  { key: d => d.counts.tidied + d.counts.dupesRemoved, label: 'Tidied up or set aside' },
  { key: d => d.counts.converted, label: 'Videos converted or edited' },
  { key: d => d.counts.generated, label: 'Images generated' },
  { key: d => d.counts.wallpapers, label: 'Wallpapers set' },
];

/** Thumbnails for the newest photos and videos. */
function useThumbs(list: MediaEntry[] | undefined): Record<string, MediaInfo> {
  const [thumbs, setThumbs] = useState<Record<string, MediaInfo>>({});
  const key = (list ?? []).map(e => e.path).join('|');
  useEffect(() => {
    if (!list?.length) return;
    const want = new Set(list.map(e => e.path));
    const add = (i: MediaInfo[]) => { const mine = i.filter(x => want.has(x.path)); if (mine.length) setThumbs(t => { const n = { ...t }; for (const x of mine) n[x.path] = x; return n; }); };
    const off = api.onLibThumb(i => add([i]));
    api.lib.thumbs(list.map(e => ({ path: e.path, size: e.size, mtime: e.mtime }))).then(add).catch(() => {});
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return thumbs;
}

/** One recent photo or video: a video plays, a photo opens its folder in the Library. */
function RecentTile({ e, info, onPlay, onOpenFolder, className = '', square = false }: { e: MediaEntry; info?: MediaInfo; onPlay: (p: string) => void; onOpenFolder: (p: string) => void; className?: string; square?: boolean }) {
  return (
    <button onClick={() => (e.kind === 'video' ? onPlay(e.path) : onOpenFolder(e.path))} title={e.name} data-recent-media={e.name} data-tilt
      className={`group relative overflow-hidden bg-panel-2 flex items-center justify-center ${square ? '' : 'rounded-[3px]'} ${className}`}>
      {info?.thumb ? <img src={info.thumb} alt="" className="ph-img-handoff absolute inset-0 h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]" draggable={false} />
        : <Icon name={e.kind === 'video' ? 'video' : 'image'} size={22} className="text-muted" />}
      {e.kind === 'video' && info?.duration ? <span className="absolute right-1.5 bottom-1.5 text-[11px] px-1.5 rounded bg-black/65 text-white tabular">{fmtClock(info.duration)}</span> : null}
      <span className="absolute inset-0 ring-1 ring-inset ring-white/0 group-hover:ring-white/30 transition" />
    </button>
  );
}

// ---------------- Darkroom ----------------
function DarkroomHome(p: Props & Shared) {
  const { d, off, pickUpscale, pickSort, onTidy, onLibrary, onPlay, onOpenFolder } = p;
  const lib = d?.library;
  const recent = d?.recent.slice(0, 5) ?? [];
  const thumbs = useThumbs(recent);
  const days = d?.time.days ?? [];
  const max = Math.max(1, ...days.map(x => x.seconds));
  const week = d?.time.week ?? 0;
  const btn = 'h-10 px-4 rounded-[10px] border font-medium flex items-center gap-2 transition';
  const time = (
    <DCard title="Time in PixHaven" aside="this week" testid="home-time">
      <div className="flex items-end gap-5 mt-3">
        <div className="font-display font-semibold text-[44px] leading-none tracking-[-0.03em] tabular whitespace-nowrap">
          {Math.floor(week / 3600)}<em className="not-italic text-xl text-muted ml-0.5 mr-2">h</em>{Math.floor(week / 60) % 60}<em className="not-italic text-xl text-muted ml-0.5">m</em>
        </div>
        <div className="flex-1 min-w-0" aria-label="Last 7 days">
          <div className="flex items-end gap-1.5 h-14">
            {days.map((x, i) => <div key={x.day} title={`${x.day}: ${fmtSpent(x.seconds)}`} className={`flex-1 rounded-t-[3px] rounded-b-[1px] ${i === days.length - 1 ? 'bg-accent' : 'bg-[color-mix(in_srgb,var(--muted)_28%,transparent)]'}`} style={{ height: `${Math.max(8, (x.seconds / max) * 100)}%` }} />)}
          </div>
          <div className="flex gap-1.5 mt-1">{days.map((x, i) => <span key={x.day} className="flex-1 text-center text-[10.5px] text-muted">{i === days.length - 1 ? 'Today' : DAY[new Date(x.day + 'T12:00').getDay()]}</span>)}</div>
        </div>
      </div>
      <div className="flex gap-6 mt-4 text-[13px] text-muted">
        <span>Today <b className="text-fg font-semibold tabular" data-testid="time-today">{fmtSpent(d?.time.today ?? 0)}</b></span>
        <span>This week <b className="text-fg font-semibold tabular">{fmtSpent(week)}</b></span>
        <span>All time <b className="text-fg font-semibold tabular">{fmtSpent(d?.time.all ?? 0)}</b></span>
      </div>
    </DCard>
  );
  const library = (
    <DCard title="Library" testid="home-library">
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 mt-3">
        <DStat v={lib ? num(lib.watched) : '–'} l="videos watched" />
        <DStat v={lib ? num(Math.max(0, lib.videos - lib.watched)) : '–'} l="not watched yet" />
        <DStat v={lib ? num(lib.people) : '–'} l="people" />
        <DStat v={lib ? fmtBytes(lib.bytes || 0) : '–'} l="storage" />
      </div>
      <div className="h-1.5 rounded-full bg-panel-2 mt-4 overflow-hidden" role="meter" aria-label="Videos watched" aria-valuemin={0} aria-valuemax={lib?.videos || 1} aria-valuenow={lib?.watched ?? 0}>
        <div className="h-full bg-accent" style={{ width: `${lib && lib.videos ? Math.min(100, (lib.watched / lib.videos) * 100) : 0}%` }} />
      </div>
    </DCard>
  );
  const doneCard = (
    <DCard title="Done with PixHaven" aside={d?.since ? `since ${new Date(d.since).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : 'all time'} testid="home-done" className="xl:row-span-2">
      <div className="mt-2">
        {DONE.map(x => (
          <div key={x.label} className="flex justify-between py-[9px] border-b border-dashed border-line last:border-0 text-[13.5px]">
            <span className="text-fg/85">{x.label}</span><b className="font-semibold tabular"><Num v={d ? num(x.key(d)) : undefined} w="w-8 h-4" /></b>
          </div>
        ))}
      </div>
    </DCard>
  );
  const recentCard = (
    <DCard title="Continue watching" testid="home-recent" className="lg:col-span-2">
      <RecentVideos onPlay={onPlay} />
    </DCard>
  );
  const labels = (
    <DCard title="Top labels" aside="hidden labels left out" testid="home-labels" className="xl:col-start-3">
      {!d ? null : !d.labels.length ? <p className="text-sm text-muted mt-3">No labels yet. The ones you use most show up here.</p> : (
        <div className="flex flex-wrap gap-2 mt-3" data-testid="top-labels">
          {d.labels.map(l => <span key={l.name} className="px-3 py-1.5 rounded-full bg-panel-2 border border-line text-[13.5px]"><span>{l.name}</span>{'\n'}<b className="text-accent font-semibold ml-1.5 tabular">{num(l.count)}</b></span>)}
        </div>
      )}
    </DCard>
  );
  const arrange = useArrange(p, 'darkroom', [
    { id: 'home-time', name: 'Time in PixHaven', node: time }, { id: 'home-library', name: 'Library', node: library },
    { id: 'home-done', name: 'Done with PixHaven', node: doneCard },
    { id: 'home-slideshow', name: 'Slideshow', node: <Slideshow onOpenFolder={onOpenFolder} rounded="rounded-md" /> },
    { id: 'home-recent', name: 'Continue watching', node: recentCard }, { id: 'home-labels', name: 'Top labels', node: labels },
    ...saverAndLook(p),
  ]);
  return (
    <div className="h-full overflow-auto">
      <div className="max-w-[1320px] mx-auto px-10 py-9 space-y-6">
        <section className="grid gap-8 items-center grid-cols-1 xl:grid-cols-[1fr_minmax(0,540px)]">
          <div className="min-w-0">
            <h1 className="font-display font-semibold text-[clamp(44px,5.2vw,68px)] leading-[.95] tracking-[-0.035em] tabular" data-testid="home-hero">
              {lib ? num(lib.photos) : '–'} photo{lib?.photos === 1 ? '' : 's'}<br /><span className="text-muted font-normal">and {lib ? num(lib.videos) : '–'} video{lib?.videos === 1 ? '' : 's'}</span>
            </h1>
            <p className="text-muted mt-4 text-[15px]" data-testid="home-summary">
              {!lib ? 'Counting your photos and videos…'
                : lib.photos + lib.videos === 0 ? 'Add a drive or folder in Videos or Library and your photos and videos show up here.'
                : `${num(lib.photos)} photo${lib.photos === 1 ? '' : 's'} and ${num(lib.videos)} video${lib.videos === 1 ? '' : 's'}: ${fmtBytes(lib.bytes || 0)} in ${lib.drives} watched folder${lib.drives === 1 ? '' : 's'}${lib.people ? `, ${num(lib.people)} people recognised` : ''}.`}
            </p>
            <div className="flex flex-wrap gap-2 mt-6">
              {!off('upscale') && <button className={`${btn} bg-accent text-accent-fg border-accent hover:brightness-110`} onClick={() => void pickUpscale()}><Icon name="sparkle" size={16} />Upscale images</button>}
              {!off('sort') && <button className={`${btn} bg-panel-2 border-line hover:border-muted/40`} onClick={() => void pickSort()}><Icon name="people" size={16} />Sort by person</button>}
              {!off('tidy') && <button className={`${btn} bg-panel-2 border-line hover:border-muted/40`} onClick={() => onTidy('dupes')}><Icon name="broom" size={16} />Tidy up</button>}
              <button className={`${btn} bg-panel-2 border-line hover:border-muted/40`} onClick={onLibrary}><Icon name="library" size={16} />Open Library</button>
              {arrange.buttons}
            </div>
          </div>
          {/* a contact sheet of the newest photos and videos */}
          {recent.length > 0 && (
            <div className="grid grid-cols-[2fr_1fr_1fr] grid-rows-[repeat(2,minmax(0,118px))] gap-1.5 p-2.5 bg-[#0c0a08] rounded-md shadow-[0_30px_60px_-30px_#000]" data-testid="contact-sheet" aria-label="Newest photos and videos">
              {recent.map((e, i) => <RecentTile key={e.path} e={e} info={thumbs[e.path]} onPlay={onPlay} onOpenFolder={onOpenFolder} className={i === 0 ? 'row-span-2' : ''} />)}
            </div>
          )}
        </section>

        <div ref={arrange.area} className="space-y-6">
          {arrange.grid ?? (
            <>
              <div className="grid gap-5 grid-cols-1 lg:grid-cols-2 xl:grid-cols-[1fr_1fr_minmax(300px,340px)]">
                {time}{library}{doneCard}
                <Slideshow onOpenFolder={onOpenFolder} rounded="rounded-md" className="min-h-[240px]" />
                {recentCard}{labels}
              </div>
              <SaverAndLook {...p} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
function DCard({ title, aside, testid, className = '', children }: { title: string; aside?: string; testid?: string; className?: string; children: ReactNode }) {
  return (
    <section className={`rounded-[14px] border border-line bg-panel px-5 py-[18px] min-w-0 ${className}`} data-testid={testid}>
      <h2 className="font-display font-semibold text-[15px] flex justify-between items-baseline gap-3"><span>{title}</span>{aside && <small className="font-sans font-normal text-xs text-muted">{aside}</small>}</h2>
      {children}
    </section>
  );
}
const DStat = ({ v, l }: { v: string; l: string }) => <div className="min-w-0"><div className="font-display font-semibold text-2xl tracking-[-0.02em] tabular truncate"><Num v={v} /></div><div className="text-[12.5px] text-muted">{l}</div></div>;

// ---------------- Studio ----------------
function StudioHome(p: Props & Shared) {
  const { d, off, pickUpscale, pickSort, onLibrary, onPlay, onOpenFolder } = p;
  const lib = d?.library;
  const recent = d?.recent ?? [];
  const thumbs = useThumbs(recent);
  const days = d?.time.days14 ?? [];
  const max = Math.max(1, ...days.map(x => x.seconds));
  const kpi = (v: string, l: ReactNode, testid?: string) => (
    <div className="px-6 py-4 border-r border-line last:border-0 min-w-0" data-testid={testid}><b className="block text-[26px] font-semibold tracking-[-0.02em] tabular truncate"><Num v={v} /></b><span className="text-[12.5px] text-muted">{l}</span></div>
  );
  const kpis = (
    <>
      {kpi(lib ? num(lib.photos) : '–', 'Photos')}
      {kpi(lib ? num(lib.videos) : '–', <>Videos <span className="text-accent ml-1">{lib ? num(lib.watched) : 0} watched</span></>)}
      {kpi(lib ? num(lib.people) : '–', 'People')}
      {kpi(lib ? fmtBytes(lib.bytes || 0) : '–', `In ${lib?.drives ?? 0} watched folder${lib?.drives === 1 ? '' : 's'}`)}
      {kpi(fmtSpent(d?.time.week ?? 0), <>This week <span className="text-accent ml-1" data-testid="time-today">{fmtSpent(d?.time.today ?? 0)} today</span></>)}
    </>
  );
  const added = (
    <section data-testid="home-added">
      <div className="flex items-baseline justify-between"><h2 className="text-sm font-semibold">Added recently</h2><button className="text-[12.5px] text-accent hover:underline" onClick={onLibrary}>Open Library</button></div>
      {!d ? null : !recent.length ? <p className="text-sm text-muted mt-3">Nothing here yet. Add a drive or folder in Videos or Library.</p> : (
        <div className="grid grid-cols-4 xl:grid-cols-6 auto-rows-[minmax(0,120px)] xl:auto-rows-[minmax(0,140px)] gap-1 mt-3" data-testid="recent-wall" aria-label="Newest photos and videos">
          {recent.map((e, i) => <RecentTile key={e.path} e={e} info={thumbs[e.path]} onPlay={onPlay} onOpenFolder={onOpenFolder} square className={i === 0 ? 'col-span-2 row-span-2' : ''} />)}
        </div>
      )}
    </section>
  );
  const recentCard = (
    <section data-testid="home-recent">
      <h2 className="text-sm font-semibold">Continue watching</h2>
      <RecentVideos onPlay={onPlay} />
    </section>
  );
  const time = (
    <section data-testid="home-time">
      <div className="flex items-baseline justify-between"><h2 className="text-sm font-semibold">Time in PixHaven</h2><span className="text-xs text-muted">last 14 days</span></div>
      <div className="flex items-end gap-[5px] h-[90px] mt-3 border-b border-line" aria-label="Last 14 days">
        {days.map((x, i) => <i key={x.day} title={`${x.day}: ${fmtSpent(x.seconds)}`} className={`flex-1 rounded-t-[2px] ${i === days.length - 1 ? 'bg-accent' : 'bg-[color-mix(in_srgb,var(--muted)_30%,transparent)]'}`} style={{ height: `${Math.max(4, (x.seconds / max) * 100)}%` }} />)}
      </div>
      <div className="flex justify-between text-[11px] text-muted mt-1"><span>{days[0] ? new Date(days[0].day + 'T12:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : ''}</span><span>Today</span></div>
      <div className="flex justify-between text-[13px] mt-3 text-muted"><span>today <b className="text-fg font-medium">{fmtSpent(d?.time.today ?? 0)}</b></span><span>This week <b className="text-fg font-medium">{fmtSpent(d?.time.week ?? 0)}</b></span><span>All time <b className="text-fg font-medium">{fmtSpent(d?.time.all ?? 0)}</b></span></div>
    </section>
  );
  const doneCard = (
    <section data-testid="home-done">
      <div className="flex items-baseline justify-between"><h2 className="text-sm font-semibold">Done with PixHaven</h2><span className="text-xs text-muted">all time</span></div>
      <table className="w-full mt-2 text-[13.5px]"><tbody>
        {DONE.map(x => <tr key={x.label} className="border-b border-line/70"><td className="py-[7px] text-fg/85">{x.label}</td><td className="py-[7px] text-right font-medium tabular"><Num v={d ? num(x.key(d)) : undefined} w="w-8 h-4" /></td></tr>)}
      </tbody></table>
    </section>
  );
  const labels = (
    <section data-testid="home-labels">
      <div className="flex items-baseline justify-between"><h2 className="text-sm font-semibold">Top labels</h2><span className="text-xs text-muted">hidden labels left out</span></div>
      {!d ? null : !d.labels.length ? <p className="text-sm text-muted mt-3">No labels yet. The ones you use most show up here.</p> : (
        <div className="mt-3 space-y-1.5" data-testid="top-labels">
          {d.labels.map(l => (
            <div key={l.name} className="relative flex justify-between px-2.5 py-[5px] text-[12.5px]">
              <i className="absolute inset-y-0 left-0 rounded bg-accent/15" style={{ width: `${Math.max(12, (l.count / d.labels[0].count) * 100)}%` }} />
              <span className="relative font-medium truncate">{l.name}</span><span className="relative text-muted tabular">{num(l.count)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
  // On the grid each part gets a box of its own (in Studio's own layout lines separate them).
  const boxed = (n: ReactNode) => <div className="rounded-xl border border-line bg-panel p-4">{n}</div>;
  const arrange = useArrange(p, 'studio', [
    { id: 'home-library', name: 'Totals', node: <div className="grid grid-cols-5 rounded-xl border border-line bg-panel" data-testid="home-library">{kpis}</div> },
    { id: 'home-slideshow', name: 'Slideshow', node: <Slideshow onOpenFolder={onOpenFolder} rounded="rounded-[10px]" /> },
    { id: 'home-added', name: 'Added recently', node: boxed(added), boxed: true }, { id: 'home-recent', name: 'Continue watching', node: boxed(recentCard), boxed: true },
    { id: 'home-time', name: 'Time in PixHaven', node: boxed(time), boxed: true }, { id: 'home-done', name: 'Done with PixHaven', node: boxed(doneCard), boxed: true },
    { id: 'home-labels', name: 'Top labels', node: boxed(labels), boxed: true }, ...saverAndLook({ ...p, flat: true }),
  ], 24);
  return (
    <div className="h-full flex flex-col min-h-0">
      <div className="h-[52px] shrink-0 border-b border-line flex items-center gap-3 px-6">
        <h1 className="text-[15px] font-semibold tracking-normal">Home</h1>
        <span className="text-[13px] text-muted truncate" data-testid="home-summary">
          {!lib ? 'Counting your photos and videos…' : lib.photos + lib.videos === 0 ? 'Add a drive or folder in Videos or Library and your photos and videos show up here.'
            : `${num(lib.photos)} photo${lib.photos === 1 ? '' : 's'} and ${num(lib.videos)} video${lib.videos === 1 ? '' : 's'} in ${lib.drives} watched folder${lib.drives === 1 ? '' : 's'}`}
        </span>
        <div className="ml-auto flex items-center gap-2 shrink-0">
          {arrange.buttons}
          <Button className="!h-8" onClick={onLibrary}><Icon name="library" size={15} />Open Library</Button>
          {!off('tidy') && <Button className="!h-8" onClick={() => p.onTidy('dupes')}><Icon name="broom" size={15} />Tidy up</Button>}
          {!off('sort') && <Button className="!h-8" onClick={() => void pickSort()}><Icon name="people" size={15} />Sort by person</Button>}
          {!off('upscale') && <Button className="!h-8" variant="primary" onClick={() => void pickUpscale()}><Icon name="sparkle" size={15} />Upscale images</Button>}
        </div>
      </div>
      {arrange.grid ? <div className="flex-1 min-h-0 overflow-auto px-6 py-5">{arrange.grid}</div> : (
        <div ref={arrange.area} className="flex-1 min-h-0 flex flex-col">
          <div className="grid grid-cols-5 border-b border-line shrink-0" data-testid="home-library">{kpis}</div>
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_380px] overflow-auto lg:overflow-hidden">
            <div className="min-h-0 lg:overflow-y-auto px-6 py-5 space-y-6">
              <Slideshow onOpenFolder={onOpenFolder} rounded="rounded-[10px]" className="h-[260px]" />
              {added}{recentCard}
              <SaverAndLook {...p} flat />
            </div>
            <aside className="min-h-0 lg:overflow-y-auto border-l border-line px-6 py-5 space-y-6">{time}{doneCard}{labels}</aside>
          </div>
        </div>
      )}
    </div>
  );
}

function Card({ title, aside, children, className = '', testid }: { title: string; aside?: string; children: ReactNode; className?: string; testid?: string }) {
  return (
    <section className={`rounded-2xl border border-line bg-panel p-5 shadow-[var(--glow)] min-w-0 ${className}`} data-testid={testid}>
      <h2 className="text-[13px] font-bold text-muted flex justify-between gap-3"><span>{title}</span>{aside && <span className="font-medium text-muted/80">{aside}</span>}</h2>
      {children}
    </section>
  );
}

/** A number that rolls into place (PIX-4 odometer); a shimmering stand-in until it is known (skeleton handoff). */
function Num({ v, w = 'w-16 h-7' }: { v: string | undefined; w?: string }) {
  return <Skeleton ready={v !== undefined && v !== '–'} className={w}><Odometer value={v ?? ''} /></Skeleton>;
}

function Stat({ value, label }: { value: string; label: string }) {
  return <div className="min-w-0"><div className="text-[26px] leading-tight font-extrabold tabular truncate" title={value}><Num v={value} /></div><div className="text-xs text-muted">{label}</div></div>;
}

function Tile({ n, label, title }: { n: number | undefined; label: string; title?: string }) {
  return (
    <div className="rounded-xl bg-panel-2 px-3.5 py-3 min-w-0" title={title}>
      <div className="text-[22px] leading-tight font-extrabold tabular"><Num v={n === undefined ? undefined : num(n)} w="w-10 h-6" /></div>
      <div className="text-xs text-muted truncate">{label}</div>
    </div>
  );
}

/** Today as a ring (share of the busiest day this week), the last 7 days as bars, this week and all time. */
function TimeCard({ d }: { d: Dashboard | null }) {
  const days = d?.time.days ?? [];
  const max = Math.max(3600, ...days.map(x => x.seconds));   // the ring fills at the busiest day, at least an hour
  const today = d?.time.today ?? 0;
  const R = 70, C = 2 * Math.PI * R;
  const share = Math.min(1, today / max);
  return (
    <section className="rounded-2xl border border-line bg-panel p-5 shadow-[var(--glow)] lg:row-span-2 flex flex-col" data-testid="home-time">
      <h2 className="text-[13px] font-bold text-muted flex justify-between"><span>Time in PixHaven</span><span className="font-medium">Today</span></h2>
      <div className="relative self-center my-4 h-[168px] w-[168px]">
        <svg viewBox="0 0 168 168" className="h-full w-full -rotate-90" aria-hidden="true">
          <circle cx="84" cy="84" r={R} fill="none" stroke="var(--panel-2)" strokeWidth="12" />
          <circle cx="84" cy="84" r={R} fill="none" stroke="url(#ring)" strokeWidth="12" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - share)} />
          <defs><linearGradient id="ring"><stop stopColor="var(--accent)" /><stop offset="1" stopColor="#6f6cf0" /></linearGradient></defs>
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <div className="text-[28px] font-extrabold tabular" data-testid="time-today">{fmtSpent(today)}</div>
          <div className="text-xs text-muted">today</div>
        </div>
      </div>
      <div className="mt-auto flex items-end gap-1.5 h-16" aria-label="Last 7 days">
        {days.map((x, i) => (
          <div key={x.day} className="flex-1 flex flex-col items-center gap-1 h-full justify-end" title={`${x.day}: ${fmtSpent(x.seconds)}`}>
            <div className={`w-full rounded-md ${i === days.length - 1 ? 'bg-accent' : 'bg-accent/25'}`} style={{ height: `${Math.max(6, (x.seconds / max) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="flex gap-1.5 mt-1">
        {days.map((x, i) => <div key={x.day} className="flex-1 text-center text-[10px] text-muted">{i === days.length - 1 ? 'Today' : DAY[new Date(x.day + 'T12:00').getDay()]}</div>)}
      </div>
      <div className="flex justify-around mt-4 pt-4 border-t border-line text-center">
        <div><div className="text-lg font-bold tabular">{fmtSpent(d?.time.week ?? 0)}</div><div className="text-xs text-muted">This week</div></div>
        <div><div className="text-lg font-bold tabular">{fmtSpent(d?.time.all ?? 0)}</div><div className="text-xs text-muted">All time</div></div>
      </div>
    </section>
  );
}

function TopLabels({ labels }: { labels: Dashboard['labels'] | null }) {
  if (!labels) return null;
  if (!labels.length) return <p className="text-sm text-muted mt-3">No labels yet. Select photos or videos and give them labels; the ones you use most show up here.</p>;
  const max = labels[0].count;
  return (
    <div className="mt-4 space-y-3" data-testid="top-labels">
      {labels.map(l => (
        <div key={l.name} className="grid grid-cols-[minmax(0,7.5rem)_1fr_3.5rem] items-center gap-3 text-sm font-semibold">
          <span className="truncate" title={l.name}>{l.name}</span>
          <div className="h-2 rounded-full bg-panel-2 overflow-hidden"><div className="h-full rounded-full bg-gradient-to-r from-[#6f6cf0] to-accent" style={{ width: `${Math.max(4, (l.count / max) * 100)}%` }} /></div>
          <span className="text-right text-muted tabular font-medium">{num(l.count)}</span>
        </div>
      ))}
    </div>
  );
}

/** Recently played videos, newest first, with where you stopped. */
function RecentVideos({ onPlay }: { onPlay: (path: string) => void }) {
  const [list, setList] = useState<RecentVideo[] | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, MediaInfo>>({});
  // 1.2.2 (PIX-4 delete collapse): removed ones fold away first, then leave the list.
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
  const remove = (p: string) => { void api.player.clearRecent([p]); setLeaving(l => new Set(l).add(p)); };
  const gone = (p: string) => { setList(l => (l ?? []).filter(x => x.path !== p)); setLeaving(l => { const n = new Set(l); n.delete(p); return n; }); };
  useEffect(() => {
    const add = (i: MediaInfo[]) => setThumbs(t => { const n = { ...t }; for (const x of i) n[x.path] = x; return n; });
    const off = api.onLibThumb(i => add([i]));
    api.player.recent().then(r => {
      setList(r);
      if (r.length) api.lib.thumbs(r.map(v => ({ path: v.path, size: v.size, mtime: v.mtime }))).then(add);
    }).catch(() => setList([]));
    return off;
  }, []);
  if (!list) return null;
  if (!list.length) return <p className="text-sm text-muted mt-3">Videos you start playing show up here, so you can carry on where you stopped.</p>;
  const name = (p: string) => p.split(/[\\/]/).pop();
  return (
    <div className="mt-3" aria-label="Recently played">
      <div className="flex gap-3 overflow-x-auto pb-1">
        {list.map(v => (
          <Collapse key={v.path} axis="x" leaving={leaving.has(v.path)} onGone={() => gone(v.path)}>
          <button onClick={() => onPlay(v.path)} title={v.path} className="group shrink-0 w-52 text-left" data-recent={name(v.path)}>
            <div className="relative aspect-video rounded-xl overflow-hidden bg-panel-2 flex items-center justify-center ring-1 ring-line group-hover:ring-accent transition" data-tilt>
              <span role="button" tabIndex={0} aria-label={`Remove ${name(v.path)} from Recently played`} title="Remove from Recently played"
                onClick={e => { e.stopPropagation(); remove(v.path); }}
                onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); remove(v.path); } }}
                className="absolute top-1.5 right-1.5 z-10 h-6 w-6 rounded-full bg-black/70 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-black"><Icon name="x" size={12} /></span>
              {thumbs[v.path]?.thumb ? <img src={thumbs[v.path].thumb!} alt="" className="ph-img-handoff h-full w-full object-cover" /> : <Icon name="video" size={24} className="text-muted" />}
              {v.duration > 0 && v.position >= 5 && (
                <div className="absolute bottom-2 inset-x-2 h-1 rounded-full bg-white/25"><div className="h-full rounded-full bg-white" style={{ width: `${Math.min(100, (v.position / v.duration) * 100)}%` }} /></div>
              )}
            </div>
            <div className="pt-2">
              <div className="text-sm font-semibold truncate">{name(v.path)}</div>
              <div className="text-xs text-muted">{v.duration > 0 && v.position >= v.duration - 1 ? `Watched · ${fmtClock(v.duration)}` : v.position >= 5 ? `${fmtClock(Math.max(0, v.duration - v.position))} left` : fmtClock(v.duration)}</div>
            </div>
          </button>
          </Collapse>
        ))}
      </div>
      {/* 1.0.9: take them off here (where each was left is kept, so they still carry on where you stopped) */}
      {/* 1.2.2 (PIX-4 hold to confirm): hold the mouse on it; everything folds away. */}
      <HoldButton className="mt-2 text-xs text-accent hover:underline rounded px-1 -mx-1" data-testid="clear-recent" holdLabel="Hold to take every video off Recently played. They still carry on where you stopped."
        onConfirm={() => { void api.player.clearRecent(); setLeaving(new Set(list.map(v => v.path))); }}>Clear all (hold)</HoldButton>
    </div>
  );
}
