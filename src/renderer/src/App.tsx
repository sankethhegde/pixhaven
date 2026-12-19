// App shell: sidebar navigation, job queue, GPU badge, battery banner, and the screens.
import { Fragment, useEffect, useState } from 'react';
import type { GpuStatus, QueueItem, Settings } from '@shared/types';
import { api, errorText } from './api';
import { LockButton, PrivacyHost } from './components/Privacy';
import { Home } from './pages/Home';
import { Upscale } from './pages/Upscale';
import { Sort } from './pages/Sort';
import { SettingsPage } from './pages/SettingsPage';
import { Tidy, type TidyTab } from './pages/Tidy';
import { LibraryTabs } from './pages/LibraryTabs';
import { Photos } from './pages/Photos';
import { Videos } from './pages/Videos';
import { Attic } from './pages/Attic';
import { AtticTransfers } from './components/attic';
import { Wallpaper } from './pages/Wallpaper';
import { VideoEditor } from './pages/VideoEditor';
import { ImageGenerator } from './pages/ImageGenerator';
import { Icon, Notice } from './components/ui';
import { BackgroundNote } from './components/BackgroundNote';
import { GOTO_EVENT, setBattery, setLite } from './lite';
import { SETTINGS_EVENT } from './background';
import type { LiteFeature } from '@shared/types';
import { liteOff } from '@shared/types';

type Page = 'home' | 'library' | 'photos' | 'videos' | 'attic' | 'wallpaper' | 'editor' | 'generator' | 'upscale' | 'sort' | 'tidy' | 'settings';
/** 1.1.2: tabs Light mode can switch off. */
/** 1.2.0: the rail's groups (Home, Browse, Create, Organise, Settings), with a divider between them. */
const GROUP: Record<Page, number> = { home: 0, library: 1, photos: 1, videos: 1, attic: 1, upscale: 2, generator: 2, editor: 2, wallpaper: 2, sort: 3, tidy: 3, settings: 4 };
const GROUP_NAME: Record<number, string> = { 1: 'Browse', 2: 'Create', 3: 'Organise' };
const short = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));
const PAGE_FEATURE: Partial<Record<Page, LiteFeature>> = { attic: 'attic', wallpaper: 'wallpaper', editor: 'editor', upscale: 'upscale', generator: 'generator', sort: 'sort', tidy: 'tidy' };

export default function App() {
  const [page, setPage] = useState<Page>('home');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [gpu, setGpu] = useState<GpuStatus | null>(null);
  const [dedicated, setDedicated] = useState(false);
  const [version, setVersion] = useState('');
  const [pending, setPending] = useState<string[] | null>(null);
  const [pendingSort, setPendingSort] = useState<string | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [onBattery, setOnBattery] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  const [tidyTab, setTidyTab] = useState<TidyTab>('dupes');
  const [pendingTidy, setPendingTidy] = useState<string | null>(null);
  const [pendingLib, setPendingLib] = useState<string | null>(null);
  const [pendingPlay, setPendingPlay] = useState<string | null>(null);
  const [libVisited, setLibVisited] = useState(false);
  const [photosVisited, setPhotosVisited] = useState(false);
  const [videosVisited, setVideosVisited] = useState(false);
  const [atticVisited, setAtticVisited] = useState(false);
  const [wallVisited, setWallVisited] = useState(false);
  const [editorVisited, setEditorVisited] = useState(false);
  const [pendingConvert, setPendingConvert] = useState<string[] | null>(null);
  const [genVisited, setGenVisited] = useState(false);
  const [describeReq, setDescribeReq] = useState<{ path: string; n: number } | null>(null);
  const [similarReq, setSimilarReq] = useState<{ path: string; n: number } | null>(null);
  const [navCount, setNavCount] = useState<Partial<Record<Page, string>>>({});

  useEffect(() => {
    api.getSettings().then(setSettings).catch(e => setFatal(errorText(e)));
    api.appInfo().then(async i => {
      setGpu(i.gpu); setDedicated(i.dedicated); setVersion(i.version); setSettings(i.settings); setOnBattery(i.onBattery);
      const s = await api.takePendingSort();
      if (s) { setPendingSort(s); setPage('sort'); }
    }).catch(e => setFatal(errorText(e)));
    api.queueList().then(setQueue);
    const offs = [
      api.onQueue(setQueue),
      api.onPower(p => setOnBattery(p.onBattery)),
      api.onOpenSort(f => { setPendingSort(f); setPage('sort'); }),
    ];
    // 1.2.0: the app background can be set from the photo viewer, far from here.
    const onSettingsEvent = (e: Event) => setSettings((e as CustomEvent<Settings>).detail);
    window.addEventListener(SETTINGS_EVENT, onSettingsEvent);
    offs.push(() => window.removeEventListener(SETTINGS_EVENT, onSettingsEvent));
    // 1.2.1: the small player's "Back to the video".
    const onGoto = (e: Event) => setPage((e as CustomEvent<Page>).detail);
    window.addEventListener(GOTO_EVENT, onGoto);
    offs.push(() => window.removeEventListener(GOTO_EVENT, onGoto));
    return () => offs.forEach(o => o());
  }, []);

  // 1.1.2 Light mode: the player and thumbnails read it from here; a tab switched off is left for Home.
  useEffect(() => { setLite(settings); }, [settings]);
  useEffect(() => { setBattery(onBattery); }, [onBattery]);
  // 1.2.1: the look (styles.css :root[data-look]); Studio's sidebar shows how many photos, videos and people there are.
  const lookNow = settings?.look ?? 'lumen';
  useEffect(() => { document.documentElement.dataset.look = lookNow; }, [lookNow]);
  useEffect(() => {
    if (lookNow !== 'studio') return;
    const read = () => void api.dashboard().then(d => setNavCount({ photos: short(d.library.photos), videos: short(d.library.videos), sort: d.library.people ? short(d.library.people) : undefined })).catch(() => {});
    read();
    const t = setInterval(read, 120_000);
    const offs = [api.onWatchChanged(read), api.onPrivacy(read)];
    return () => { clearInterval(t); offs.forEach(o => o()); };
  }, [lookNow]);
  // 1.2.0: with a background picture the panels turn see-through (styles.css, html[data-bg]).
  useEffect(() => { if (settings?.background?.path) document.documentElement.dataset.bg = ''; else delete document.documentElement.dataset.bg; }, [settings?.background?.path]);
  useEffect(() => { const f = PAGE_FEATURE[page]; if (f && liteOff(settings, f)) setPage('home'); }, [settings, page]);

  // Lets automated end-to-end tests open files without the OS file dialog.
  useEffect(() => {
    const w = window as unknown as { __clearupOpen?: (p: string[]) => void; __clearupSort?: (f: string) => void; __clearupTidy?: (f: string, t: TidyTab) => void; __clearupLibrary?: (f: string) => void };
    w.__clearupLibrary = f => { setPendingLib(f); setPage('library'); };
    w.__clearupTidy = (f, t) => { setTidyTab(t); setPendingTidy(f); setPage('tidy'); };
    w.__clearupOpen = paths => { setPending(paths); setPage('upscale'); };
    w.__clearupSort = f => { setPendingSort(f); setPage('sort'); };
    (w as { __clearupPage?: (p: Page) => void }).__clearupPage = p => setPage(p);
    (w as { __clearupConvert?: (p: string[]) => void }).__clearupConvert = p => { setPendingConvert(p); setPage('editor'); };
    (w as { __clearupDescribe?: (p: string) => void }).__clearupDescribe = p => { setDescribeReq({ path: p, n: Date.now() }); setPage('generator'); };
    (w as { __clearupSimilar?: (p: string) => void }).__clearupSimilar = p => { setSimilarReq({ path: p, n: Date.now() }); setPage('generator'); };
  }, []);

  if (fatal) return <div className="p-8"><Notice tone="danger">PixHaven could not start: {fatal}</Notice></div>;
  if (!settings) return null;

  const allow4k = dedicated || !settings.lowSpec;
  const upscaleFiles = (paths: string[]) => { setPending(paths); setPage('upscale'); };
  const nav = ([
    { id: 'home', label: 'Home', icon: 'home' },
    { id: 'library', label: 'Library', icon: 'library' },
    { id: 'photos', label: 'Photos', icon: 'image' },
    { id: 'videos', label: 'Videos', icon: 'video' },
    { id: 'attic', label: 'Attic', icon: 'attic' },
    { id: 'upscale', label: 'Upscale', icon: 'sparkle' },
    { id: 'generator', label: 'Image Generator', icon: 'wand' },
    { id: 'editor', label: 'Video editor', icon: 'film' },
    { id: 'wallpaper', label: 'Wallpapers', icon: 'monitor' },
    { id: 'sort', label: 'Sort by person', icon: 'people' },
    { id: 'tidy', label: 'Tidy up', icon: 'broom' },
    { id: 'settings', label: 'Settings', icon: 'settings' },
  ] as { id: Page; label: string; icon: string }[]).filter(n => !PAGE_FEATURE[n.id] || !liteOff(settings, PAGE_FEATURE[n.id]!));   // 1.1.2: Saver mode hides what is off
  const running = queue.find(q => q.state === 'running');
  if (page === 'library' && !libVisited) setLibVisited(true);
  if (page === 'photos' && !photosVisited) setPhotosVisited(true);
  if (page === 'videos' && !videosVisited) setVideosVisited(true);
  if (page === 'attic' && !atticVisited) setAtticVisited(true);
  if (page === 'wallpaper' && !wallVisited) setWallVisited(true);
  if (page === 'editor' && !editorVisited) setEditorVisited(true);
  const convertFiles = (paths: string[]) => { setPendingConvert(paths); setPage('editor'); };
  if (page === 'generator' && !genVisited) setGenVisited(true);
  const sortFolder = (f: string) => { setPendingSort(f); setPage('sort'); };
  const describePicture = (p: string) => { setDescribeReq({ path: p, n: Date.now() }); setPage('generator'); };
  const similarPicture = (p: string) => { setSimilarReq({ path: p, n: Date.now() }); setPage('generator'); };
  const bg = settings.background?.path ? settings.background : null;
  const look = settings.look ?? 'lumen';
  const rail = look !== 'darkroom' && look !== 'studio';   // 1.2.2: the five newer looks use Lumen's rail and Home
  const cpuMode = settings.cpuOnly || (gpu !== null && !gpu.ok);

  const railFoot = (
    <div className={rail ? 'mt-auto pt-2 flex flex-col items-center gap-1 w-full' : `${look === 'studio' ? 'pt-3' : 'mt-auto pt-3'} flex flex-wrap justify-center gap-1 w-full`}>
      {settings.lite?.on && (
        <button onClick={() => setPage('settings')} className="w-[78px] rounded-xl bg-accent-soft text-accent px-1 py-1.5 text-[10.5px] font-semibold flex flex-col items-center gap-1" data-testid="lite-badge" title="Saver mode is on: only what you chose runs (Settings)">
          <Icon name="leaf" size={16} />Saver mode
        </button>
      )}
      <BackgroundNote />
      {queue.length > 0 && (
        <button onClick={() => setShowQueue(!showQueue)} className="w-[78px] rounded-xl px-1 py-1.5 hover:bg-panel-2 flex flex-col items-center gap-1 text-[10.5px] font-semibold" aria-expanded={showQueue} title={running?.label ?? 'Job queue'}>
          <span className="h-4 w-4 rounded-full border-2 border-accent border-t-transparent animate-spin" />
          {queue.length === 1 ? '1 job' : `${queue.length} jobs`}
        </button>
      )}
      {showQueue && queue.length > 0 && (
        <div className="ph-pop absolute bottom-3 left-full ml-2 w-72 rounded-xl border border-line bg-panel shadow-2xl p-2 z-30" data-origin="bottom-left" role="dialog" aria-label="Job queue">
          <div className="text-xs font-semibold text-muted px-2 py-1">Jobs run one after another</div>
          {queue.map((q, i) => (
            <div key={q.id} className="flex items-center gap-2 px-2 h-9 text-sm">
              <span className="text-xs text-muted w-14">{q.state === 'running' ? 'Running' : `#${i}`}</span>
              <span className="truncate flex-1">{q.label}</span>
              {q.kind !== 'apply' && q.kind !== 'undo' && (
                <button onClick={() => api.queueCancel(q.id)} className="text-muted hover:text-danger" aria-label={`Cancel ${q.label}`}><Icon name="x" size={14} /></button>
              )}
            </div>
          ))}
        </div>
      )}
      <LockButton />
      <GpuBadge gpu={gpu} lowSpec={settings.lowSpec} cpu={cpuMode} onClick={() => setPage('settings')} />
    </div>
  );

  return (
    <div className="h-full flex">
      {bg && (
        <div className="app-bg" aria-hidden="true" data-testid="app-bg" style={{ ['--bg-blur' as string]: `${bg.blur}px`, ['--bg-dim' as string]: bg.dim / 100 }}>
          <div style={{ backgroundImage: `url("clearup://img/${encodeURIComponent(bg.path!)}")` }} />
        </div>
      )}
      {/* 1.2.0 Lumen: a narrow rail, icons with their names under them, grouped Browse / Create / Organise. */}
      {rail ? (
      <nav data-sidebar="rail" className="w-[92px] shrink-0 bg-[var(--rail)] backdrop-blur-xl border-r border-line flex flex-col items-center py-3 gap-0.5 relative z-20">
        <img src="./icon.svg" alt="PixHaven" title="PixHaven" className="h-9 w-9 mt-1 mb-3" />
        {nav.map((n, i) => (
          <Fragment key={n.id}>
            {i > 0 && GROUP[n.id] !== GROUP[nav[i - 1].id] && <div className="w-8 h-px bg-line my-1.5 shrink-0" aria-hidden="true" />}
            <button onClick={() => setPage(n.id)} aria-current={page === n.id ? 'page' : undefined} title={n.id === 'wallpaper' ? 'Wallpaper recommended' : n.label}
              className={`group w-[78px] flex flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-[10.5px] leading-[1.15] font-semibold text-center transition
                ${page === n.id ? 'bg-accent-soft text-fg' : 'text-muted hover:text-fg hover:bg-panel-2'}`}>
              <Icon name={n.icon} size={20} className={page === n.id ? 'text-accent' : ''} />{n.label}
            </button>
          </Fragment>
        ))}
        {railFoot}
      </nav>
      ) : (
      /* 1.2.1 Darkroom and Studio: a text sidebar with the groups named; Studio shows how many there are of each. */
      <nav data-sidebar={look} className={`${look === 'studio' ? 'w-[212px] px-2.5 py-4' : 'w-[232px] px-3.5 py-5'} shrink-0 bg-[var(--rail)] backdrop-blur-xl border-r border-line flex flex-col gap-0.5 relative z-20`}>
        <div className={`flex items-center gap-2.5 px-2.5 ${look === 'studio' ? 'pb-4 text-base font-semibold' : 'pb-5 text-xl font-bold font-display tracking-tight'}`}>
          <img src="./icon.svg" alt="" className={look === 'studio' ? 'h-6 w-6' : 'h-7 w-7'} />PixHaven
        </div>
        {nav.map((n, i) => {
          const newGroup = i > 0 && GROUP[n.id] !== GROUP[nav[i - 1].id];
          const count = look === 'studio' ? navCount[n.id] : undefined;
          return (
            <Fragment key={n.id}>
              {newGroup && (GROUP_NAME[GROUP[n.id]]
                ? <div className="px-2.5 pt-4 pb-1.5 text-xs font-medium text-muted/80" aria-hidden="true">{GROUP_NAME[GROUP[n.id]]}</div>
                : <div className={look === 'studio' ? 'mt-auto' : 'h-4 shrink-0'} aria-hidden="true" />)}
              <button onClick={() => setPage(n.id)} aria-current={page === n.id ? 'page' : undefined} title={n.id === 'wallpaper' ? 'Wallpaper recommended' : n.label}
                data-count={count} className={`side-item flex items-center gap-2.5 text-left transition shrink-0
                  ${look === 'studio' ? 'h-8 px-2.5 rounded-md text-[13.5px]' : 'h-9 px-2.5 rounded-[9px] text-[14px]'}
                  ${page === n.id
                    ? (look === 'studio' ? 'bg-panel-2 text-fg font-medium shadow-[inset_2px_0_0_var(--accent)]' : 'bg-accent-soft text-accent font-medium')
                    : 'text-fg/80 hover:text-fg hover:bg-panel-2'}`}>
                {look !== 'studio' && <Icon name={n.icon} size={17} className="shrink-0" />}{n.label}
              </button>
            </Fragment>
          );
        })}
        {railFoot}
      </nav>
      )}
      <main className="flex-1 min-w-0 flex flex-col">
        {onBattery && (page === 'upscale' || page === 'sort' || page === 'tidy' || page === 'generator') && (
          <div className="flex items-center gap-2 px-5 h-9 text-sm bg-warn-soft text-warn border-b border-line shrink-0" role="status">
            <Icon name="battery" size={16} />On battery power: long jobs run slower and drain the battery. Plug in for best speed.
          </div>
        )}
        <AtticTransfers />
        <div className="flex-1 min-h-0">
          {page === 'home' && <Home settings={settings} onSettings={setSettings} onUpscale={upscaleFiles} onSort={f => { setPendingSort(f); setPage('sort'); }}
            onTidy={tab => { setTidyTab(tab); setPage('tidy'); }} onLibrary={() => setPage('library')}
            onPlay={p => { setPendingLib(p.replace(/[\\/][^\\/]*$/, '')); setPendingPlay(p); setPage('library'); }} onSettingsPage={() => setPage('settings')}
            onOpenFolder={p => { setPendingLib(p.replace(/[\\/][^\\/]*$/, '')); setPage('library'); }} />}
          {/* Mounted on first visit, then kept: the folder, scroll position and thumbnails stay. */}
          {libVisited && (
            <div className={page === 'library' ? 'h-full' : 'hidden'}>
              <LibraryTabs settings={settings} onSettings={setSettings} active={page === 'library'} initialDir={pendingLib} onConsumedInitial={() => setPendingLib(null)}
                initialPlay={pendingPlay} onPlayed={() => setPendingPlay(null)}
                onUpscale={upscaleFiles} onSort={sortFolder} onDescribe={describePicture} onSimilar={similarPicture} onConvert={convertFiles} />
            </div>
          )}
          {genVisited && (
            <div className={page === 'generator' ? 'h-full' : 'hidden'}>
              <ImageGenerator settings={settings} onSettings={setSettings} active={page === 'generator'} onUpscale={upscaleFiles} describeRequest={describeReq} similarRequest={similarReq} />
            </div>
          )}
          {editorVisited && (
            <div className={page === 'editor' ? 'h-full' : 'hidden'}>
              <VideoEditor active={page === 'editor'} incoming={pendingConvert} onConsumed={() => setPendingConvert(null)} />
            </div>
          )}
          {wallVisited && (
            <div className={page === 'wallpaper' ? 'h-full' : 'hidden'}>
              <Wallpaper active={page === 'wallpaper'} onUpscale={upscaleFiles} onSort={sortFolder} onDescribe={describePicture} onSimilar={similarPicture} />
            </div>
          )}
          {atticVisited && (
            <div className={page === 'attic' ? 'h-full' : 'hidden'}>
              <Attic active={page === 'attic'} />
            </div>
          )}
          {videosVisited && (
            <div className={page === 'videos' ? 'h-full' : 'hidden'}>
              <Videos active={page === 'videos'} />
            </div>
          )}
          {photosVisited && (
            <div className={page === 'photos' ? 'h-full' : 'hidden'}>
              <Photos active={page === 'photos'} onUpscale={upscaleFiles} onSort={sortFolder} onDescribe={describePicture} onSimilar={similarPicture} />
            </div>
          )}
          {/* Kept mounted so running jobs and results survive visiting other pages. */}
          <div className={page === 'upscale' ? 'h-full' : 'hidden'}>
            <Upscale settings={settings} onSettings={setSettings} allow4k={allow4k} cpuMode={cpuMode} initialPaths={pending} onConsumedInitial={() => setPending(null)} />
          </div>
          <div className={page === 'sort' ? 'h-full' : 'hidden'}>
            <Sort settings={settings} onSettings={setSettings} initialFolder={pendingSort} onConsumedInitial={() => setPendingSort(null)} onUpscale={upscaleFiles} />
          </div>
          <div className={page === 'tidy' ? 'h-full' : 'hidden'}>
            <Tidy settings={settings} onSettings={setSettings} tab={tidyTab} onTab={setTidyTab} initialFolder={pendingTidy} onConsumedInitial={() => setPendingTidy(null)} />
          </div>
          {page === 'settings' && (
            <SettingsPage settings={settings} gpu={gpu} dedicated={dedicated} version={version} onSettings={setSettings}
              onGpu={(g, d) => { setGpu(g); setDedicated(d); }} />
          )}
        </div>
      </main>
      <PrivacyHost />
    </div>
  );
}

function GpuBadge({ gpu, lowSpec, cpu, onClick }: { gpu: GpuStatus | null; lowSpec: boolean; cpu: boolean; onClick: () => void }) {
  const name = gpu?.vulkan[0] ?? gpu?.gpus[0]?.name;
  const what = gpu === null ? 'Detecting graphics…' : cpu ? 'CPU mode (slower)' : (name ?? 'GPU');
  return (
    <button onClick={onClick} className="w-[78px] rounded-xl px-1 py-1.5 hover:bg-panel-2 flex flex-col items-center gap-1 text-[10.5px] font-semibold text-muted hover:text-fg"
      title={`${what}. ${lowSpec ? 'Low-spec mode on' : 'Low-spec mode off'}. Graphics settings`}>
      <span className="relative"><Icon name="chip" size={18} /><span className={`absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-[var(--bg)] ${gpu === null ? 'bg-line' : cpu ? 'bg-warn' : 'bg-ok'}`} /></span>
      {gpu === null ? '…' : cpu ? 'CPU' : 'GPU'}
      <span className="sr-only">{what}. {lowSpec ? 'Low-spec mode on' : 'Low-spec mode off'}</span>
    </button>
  );
}
