// 1.2.0 Home: a dashboard of the library — time spent in PixHaven, what was done with it, the photos and videos, the most
// used labels and the videos to carry on with — plus the quick actions, Saver mode and how PixHaven looks.
import { useEffect, useState, type ReactNode } from 'react';
import { api, fmtBytes, fmtClock } from '../api';
import { Button, Icon, Toggle } from '../components/ui';
import { liteOff } from '@shared/types';
import { ThemeSwitch } from '../components/ThemeSwitch';
import { BackgroundPicker } from '../components/BackgroundPicker';
import type { Dashboard, MediaInfo, RecentVideo, Settings } from '@shared/types';

interface Props {
  settings: Settings;
  onSettings: (s: Settings) => void;
  onUpscale: (paths: string[]) => void;
  onSort: (folder: string) => void;
  onTidy: (tab: 'dupes' | 'organize') => void;
  onLibrary: () => void;
  onPlay: (path: string) => void;
  onSettingsPage: () => void;   // Saver mode's choices
}

const num = (n: number) => n.toLocaleString();
/** 1 h 12 m, 45 m, 0 m */
export function fmtSpent(s: number): string {
  const m = Math.floor(s / 60), h = Math.floor(m / 60);
  return h ? `${h} h ${m % 60} m` : `${m} m`;
}
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function Home({ settings, onSettings, onUpscale, onSort, onTidy, onLibrary, onPlay, onSettingsPage }: Props) {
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

  const lib = d?.library;
  const pickUpscale = async () => { const p = await api.openImages(); if (p.length) onUpscale(p); };
  const pickSort = async () => { const f = await api.openFolder('Choose a folder of photos to sort'); if (f) onSort(f); };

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
            {!off('upscale') && <Button variant="primary" className="!rounded-full !px-4" onClick={() => void pickUpscale()}><Icon name="sparkle" size={16} />Upscale images</Button>}
            {!off('sort') && <Button className="!rounded-full !px-4" onClick={() => void pickSort()}><Icon name="people" size={16} />Sort by person</Button>}
            {!off('tidy') && <Button className="!rounded-full !px-4" onClick={() => onTidy('dupes')} title="Find duplicates and blurry photos"><Icon name="broom" size={16} />Tidy up</Button>}
            <Button className="!rounded-full !px-4" onClick={onLibrary}><Icon name="library" size={16} />Open Library</Button>
          </div>
        </header>

        <div className="grid gap-4 grid-cols-1 lg:grid-cols-[290px_1fr_1fr]">
          <TimeCard d={d} />
          <Card title="Library" testid="home-library">
            <div className="grid grid-cols-4 gap-3 mt-3">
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
          <Card title="Recently played" className="lg:col-start-2" testid="home-recent">
            <RecentVideos onPlay={onPlay} />
          </Card>
          <Card title="Top labels" aside="hidden labels left out" testid="home-labels">
            <TopLabels labels={d?.labels ?? null} />
          </Card>
        </div>

        <div className="grid gap-4 grid-cols-1 lg:grid-cols-2">
          {/* 1.1.2 Saver mode (was "Light mode"): only what you chose in Settings runs, so PixHaven uses less of the computer. */}
          <div className={`rounded-2xl border p-5 flex items-center gap-4 shadow-[var(--glow)] ${lite.on ? 'border-accent/50 bg-accent-soft' : 'border-line bg-panel'}`} data-testid="lite-card">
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
          <div className="rounded-2xl border border-line bg-panel p-5 space-y-4 shadow-[var(--glow)]" data-testid="home-appearance">
            <div className="flex items-center justify-between gap-3">
              <div className="font-semibold">Appearance</div>
              <ThemeSwitch settings={settings} onSettings={onSettings} />
            </div>
            <BackgroundPicker settings={settings} compact />
          </div>
        </div>
      </div>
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

function Stat({ value, label }: { value: string; label: string }) {
  return <div className="min-w-0"><div className="text-[26px] leading-tight font-extrabold tabular truncate" title={value}>{value}</div><div className="text-xs text-muted">{label}</div></div>;
}

function Tile({ n, label, title }: { n: number | undefined; label: string; title?: string }) {
  return (
    <div className="rounded-xl bg-panel-2 px-3.5 py-3 min-w-0" title={title}>
      <div className="text-[22px] leading-tight font-extrabold tabular">{n === undefined ? '–' : num(n)}</div>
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
          <button key={v.path} onClick={() => onPlay(v.path)} title={v.path} className="group shrink-0 w-52 text-left" data-recent={name(v.path)}>
            <div className="relative aspect-video rounded-xl overflow-hidden bg-panel-2 flex items-center justify-center ring-1 ring-line group-hover:ring-accent transition">
              <span role="button" tabIndex={0} aria-label={`Remove ${name(v.path)} from Recently played`} title="Remove from Recently played"
                onClick={e => { e.stopPropagation(); void api.player.clearRecent([v.path]).then(() => setList(l => (l ?? []).filter(x => x.path !== v.path))); }}
                onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); void api.player.clearRecent([v.path]).then(() => setList(l => (l ?? []).filter(x => x.path !== v.path))); } }}
                className="absolute top-1.5 right-1.5 z-10 h-6 w-6 rounded-full bg-black/70 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-black"><Icon name="x" size={12} /></span>
              {thumbs[v.path]?.thumb ? <img src={thumbs[v.path].thumb!} alt="" className="h-full w-full object-cover" /> : <Icon name="video" size={24} className="text-muted" />}
              {v.duration > 0 && v.position >= 5 && (
                <div className="absolute bottom-2 inset-x-2 h-1 rounded-full bg-white/25"><div className="h-full rounded-full bg-white" style={{ width: `${Math.min(100, (v.position / v.duration) * 100)}%` }} /></div>
              )}
            </div>
            <div className="pt-2">
              <div className="text-sm font-semibold truncate">{name(v.path)}</div>
              <div className="text-xs text-muted">{v.duration > 0 && v.position >= v.duration - 1 ? `Watched · ${fmtClock(v.duration)}` : v.position >= 5 ? `${fmtClock(Math.max(0, v.duration - v.position))} left` : fmtClock(v.duration)}</div>
            </div>
          </button>
        ))}
      </div>
      {/* 1.0.9: take them off here (where each was left is kept, so they still carry on where you stopped) */}
      <button className="mt-2 text-xs text-accent hover:underline" data-testid="clear-recent" title="Take every video off Recently played. They still carry on where you stopped."
        onClick={() => { void api.player.clearRecent().then(() => setList([])); }}>Clear all</button>
    </div>
  );
}
