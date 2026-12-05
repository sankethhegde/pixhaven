// App shell: sidebar navigation, job queue, GPU badge, battery banner, and the screens.
import { useEffect, useState } from 'react';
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
import { setBattery, setLite } from './lite';
import type { LiteFeature } from '@shared/types';
import { liteOff } from '@shared/types';

type Page = 'home' | 'library' | 'photos' | 'videos' | 'attic' | 'wallpaper' | 'editor' | 'generator' | 'upscale' | 'sort' | 'tidy' | 'settings';
/** 1.1.2: tabs Light mode can switch off. */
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
    return () => offs.forEach(o => o());
  }, []);

  // 1.1.2 Light mode: the player and thumbnails read it from here; a tab switched off is left for Home.
  useEffect(() => { setLite(settings); }, [settings]);
  useEffect(() => { setBattery(onBattery); }, [onBattery]);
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
    { id: 'wallpaper', label: 'Wallpapers', icon: 'grid' },
    { id: 'editor', label: 'Video editor', icon: 'video' },
    { id: 'upscale', label: 'Upscale', icon: 'sparkle' },
    { id: 'generator', label: 'Image Generator', icon: 'wand' },
    { id: 'sort', label: 'Sort by person', icon: 'people' },
    { id: 'tidy', label: 'Tidy up', icon: 'broom' },
    { id: 'settings', label: 'Settings', icon: 'settings' },
  ] as { id: Page; label: string; icon: string }[]).filter(n => !PAGE_FEATURE[n.id] || !liteOff(settings, PAGE_FEATURE[n.id]!));   // 1.1.2: Light mode hides what is off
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
  const cpuMode = settings.cpuOnly || (gpu !== null && !gpu.ok);

  return (
    <div className="h-full flex">
      <nav className="w-[200px] shrink-0 bg-panel border-r border-line flex flex-col p-3 gap-1">
        <div className="flex items-center gap-2 px-2 h-12 mb-2">
          <img src="./icon.svg" alt="" className="h-7 w-7" />
          <span className="font-semibold text-base tracking-tight">PixHaven</span>
        </div>
        {nav.map(n => (
          <button key={n.id} onClick={() => setPage(n.id)} aria-current={page === n.id ? 'page' : undefined} title={n.id === 'wallpaper' ? 'Wallpaper recommended' : undefined}
            className={`flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-sm font-medium text-left whitespace-nowrap transition
              ${page === n.id ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg hover:bg-panel-2'}`}>
            <Icon name={n.icon} size={17} />{n.label}
          </button>
        ))}
        <div className="mt-auto space-y-2 relative">
          {settings.lite?.on && (
            <button onClick={() => setPage('settings')} className="w-full text-left rounded-lg bg-accent-soft text-accent px-2.5 py-1.5 text-xs font-medium flex items-center gap-1.5" data-testid="lite-badge" title="Light mode is on: only what you chose runs (Settings)">
              <Icon name="sparkle" size={13} />Light mode
            </button>
          )}
          <BackgroundNote />
          {queue.length > 0 && (
            <button onClick={() => setShowQueue(!showQueue)} className="w-full text-left rounded-lg border border-line px-2.5 py-2 hover:bg-panel-2" aria-expanded={showQueue}>
              <div className="flex items-center gap-1.5 text-xs font-medium">
                <span className="h-3 w-3 rounded-full border-2 border-accent border-t-transparent animate-spin" />
                <span className="truncate">{running?.label ?? 'Waiting…'}</span>
              </div>
              <div className="text-[11px] text-muted mt-0.5">{queue.length > 1 ? `${queue.length - 1} more waiting` : 'Job queue'}</div>
            </button>
          )}
          {showQueue && queue.length > 0 && (
            <div className="absolute bottom-full left-0 mb-2 w-72 rounded-xl border border-line bg-panel shadow-xl p-2 z-30" role="dialog" aria-label="Job queue">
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
      </nav>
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
            onPlay={p => { setPendingLib(p.replace(/[\\/][^\\/]*$/, '')); setPendingPlay(p); setPage('library'); }} onSettingsPage={() => setPage('settings')} />}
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
  return (
    <button onClick={onClick} className="w-full text-left rounded-lg border border-line px-2.5 py-2 hover:bg-panel-2" title="Graphics settings">
      <div className="flex items-center gap-1.5 text-xs font-medium">
        <span className={`h-2 w-2 rounded-full ${gpu === null ? 'bg-line' : cpu ? 'bg-warn' : 'bg-ok'}`} />
        <span className="truncate">{gpu === null ? 'Detecting graphics…' : cpu ? 'CPU mode (slower)' : (name ?? 'GPU')}</span>
      </div>
      <div className="text-[11px] text-muted mt-0.5">{lowSpec ? 'Low-spec mode on' : 'Low-spec mode off'}</div>
    </button>
  );
}
