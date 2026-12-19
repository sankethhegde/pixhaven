// Settings (GEN-03/04/05): GPU, low-spec mode, tile size, threads, output folder, theme, logs, licences.
import { useEffect, useState, type ReactNode } from 'react';
import type { DescribeStatus, GenStatus, GpuStatus, ModelDownload, ModelId, PortfolioFolder, PortfolioStatus, Settings, Theme, UpdateStatus } from '@shared/types';
import { api, errorText, fmtBytes } from '../api';
import { Button, Icon, Notice, Segmented, Toggle } from '../components/ui';
import { BackgroundPicker } from '../components/BackgroundPicker';
import { LookPicker } from '../components/LookPicker';
import { themeWipe } from '../themeWipe';
import { HoldButton } from '../components/craft';
import { LabelsSettings } from '../components/LabelsSettings';
import { ShortcutsSettings, WatchedSettings } from '../components/WatchedSettings';
import { LITE_FEATURES } from '@shared/types';
import { askPassword, toggleLock, usePrivacy } from '../components/Privacy';

interface Props {
  settings: Settings;
  gpu: GpuStatus | null;
  dedicated: boolean;
  version: string;
  onSettings: (s: Settings) => void;
  onGpu: (g: GpuStatus, dedicated: boolean) => void;
}

export function SettingsPage({ settings, gpu, dedicated, version, onSettings, onGpu }: Props) {
  const [detecting, setDetecting] = useState(false);
  const [licences, setLicences] = useState<{ name: string; text: string }[]>([]);
  const [openLicence, setOpenLicence] = useState<string | null>(null);
  const [faceBytes, setFaceBytes] = useState<number | null>(null);
  const [gen, setGen] = useState<GenStatus | null>(null);
  const [confirmGen, setConfirmGen] = useState(false);
  const [desc, setDesc] = useState<DescribeStatus | null>(null);
  useEffect(() => { void api.describe.status().then(setDesc); }, []);
  useEffect(() => { void api.gen.status().then(setGen); }, []);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [models, setModels] = useState<{ installed: Record<ModelId, boolean>; download: ModelDownload; sizeMb: number } | null>(null);
  const [upd, setUpd] = useState<UpdateStatus>({ state: 'idle' });
  const [thumbBytes, setThumbBytes] = useState<number | null>(null);
  useEffect(() => {
    api.licences().then(setLicences);
    api.sort.dataSize().then(setFaceBytes);
    api.modelsStatus().then(setModels);
    api.updateStatus().then(setUpd);
    api.lib.cacheSize().then(setThumbBytes);
    const offs = [api.onModels(() => api.modelsStatus().then(setModels)), api.onUpdate(setUpd)];
    return () => offs.forEach(o => o());
  }, []);
  const setSort = (patch: Partial<Settings['sort']>) => set({ sort: { ...settings.sort, ...patch } });

  const set = async (patch: Partial<Settings>) => onSettings(await api.setSettings(patch));
  const redetect = async () => {
    setDetecting(true);
    try { const r = await api.detectGpu(); onGpu(r.gpu, r.dedicated); } finally { setDetecting(false); }
  };
  const chooseOutput = async () => {
    const dir = await api.openFolder('Choose where upscaled images are saved');
    if (dir) set({ outputDir: dir });
  };

  return (
    <div className="h-full overflow-auto p-8">
      <div className="max-w-2xl mx-auto space-y-6">
        <h1 className="text-[28px] font-bold">Settings</h1>

        <Card title="Appearance">
          {/* 1.2.1: a look for the mood (colours, type, sidebar and Home), in light or dark */}
          <div className="space-y-2">
            <div><div className="text-sm font-medium">Look</div><div className="text-xs text-muted mt-0.5">Changes the colours, type, sidebar and Home. Each look has a light and a dark version (Theme).</div></div>
            <LookPicker settings={settings} onSettings={onSettings} />
          </div>
          <Row label="Theme">
            <Segmented<Theme> label="Theme" value={settings.theme} onChange={theme => void themeWipe(() => set({ theme }))}
              options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
          </Row>
          {/* 1.2.0: a picture behind the whole app */}
          <BackgroundPicker settings={settings} />
        </Card>

        {/* 1.1.2 Saver mode (called Light mode until 1.2.0) */}
        <Card title="Saver mode">
          <div className="flex items-center gap-3" data-testid="lite-settings">
            <div className="flex-1 text-sm text-muted">On: only browsing, playing and the features ticked below run. The rest is switched off (its tab is hidden and nothing of it runs in the background). Also on Home.</div>
            <Toggle checked={!!settings.lite?.on} onChange={on => void set({ lite: { ...(settings.lite ?? { keep: [] }), on } })} label="Saver mode" />
          </div>
          <div className="space-y-2">
            <div className="text-sm font-semibold text-muted">Keep these in Saver mode</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
            {LITE_FEATURES.map(f => {
              const keep = settings.lite?.keep ?? [];
              const on = keep.includes(f.id);
              return (
                <label key={f.id} className={`flex items-start gap-2.5 p-2 rounded-lg cursor-pointer border ${on ? 'border-accent/40 bg-accent-soft/40' : 'border-transparent hover:bg-panel-2'}`} data-lite-feature={f.id} title={f.note}>
                  <input type="checkbox" className="mt-0.5 accent-[var(--color-accent)]" checked={on} aria-label={f.label}
                    onChange={() => void set({ lite: { on: !!settings.lite?.on, keep: on ? keep.filter(x => x !== f.id) : [...keep, f.id] } })} />
                  <span className="min-w-0"><span className="text-sm">{f.label}</span><span className="block text-xs text-muted line-clamp-2">{f.note}</span></span>
                </label>
              );
            })}
            </div>
          </div>
        </Card>

        <Card title="Graphics">
          {gpu === null ? <div className="text-sm text-muted">Detecting…</div> : (
            <div className="space-y-3">
              {gpu.gpus.map(g => (
                <div key={g.name} className="flex items-center gap-3 text-sm">
                  <Icon name="chip" size={18} className="text-muted" />
                  <span className="font-medium flex-1">{g.name}</span>
                  <span className="text-xs text-muted">{g.integrated ? 'Integrated (shares system memory)' : 'Dedicated'}</span>
                </div>
              ))}
              {!gpu.ok && <Notice tone="danger">The upscaling engine could not find a Vulkan graphics device. Update your graphics driver, then press Detect again.</Notice>}
              {gpu.vulkan.length > 1 && (
                <Row label="Use graphics" hint="Which device runs the AI model.">
                  <select aria-label="Graphics device" value={settings.gpuId ?? ''} onChange={e => set({ gpuId: e.target.value === '' ? null : Number(e.target.value) })}
                    className="h-9 rounded-lg border border-line bg-panel px-2.5 text-sm">
                    <option value="">Automatic</option>
                    {gpu.vulkan.map((n, i) => <option key={n} value={i}>{n}</option>)}
                  </select>
                </Row>
              )}
            </div>
          )}
          <div className="pt-1"><Button onClick={redetect} disabled={detecting}>{detecting ? 'Detecting…' : 'Detect again'}</Button></div>
        </Card>

        <Card title="Performance">
          <Row label="Low-spec mode" hint={`Smaller tiles, Fast model for folders, no 4K. ${settings.lowSpecAuto ? `Set automatically: ${dedicated ? 'dedicated GPU found, so off' : 'integrated graphics, so on'}.` : 'Set by you.'}`}>
            <Toggle label="Low-spec mode" checked={settings.lowSpec} onChange={v => set({ lowSpec: v, lowSpecAuto: false, tileSize: v ? 192 : 0 })} />
          </Row>
          <Row label="Tile size" hint="Smaller tiles use less graphics memory. PixHaven halves it automatically if memory runs out.">
            <select aria-label="Tile size" value={settings.tileSize} onChange={e => set({ tileSize: Number(e.target.value) })}
              className="h-9 rounded-lg border border-line bg-panel px-2.5 text-sm">
              <option value={0}>Automatic</option>
              {[512, 256, 192, 128, 64].map(t => <option key={t} value={t}>{t} px</option>)}
            </select>
          </Row>
          <Row label="Use the processor only (CPU mode)" hint={gpu && !gpu.ok ? 'On automatically: no usable Vulkan graphics was found.' : 'For PCs where the graphics driver misbehaves. About 20× slower.'}>
            <Toggle label="CPU mode" checked={settings.cpuOnly || (!!gpu && !gpu.ok)} onChange={v => set({ cpuOnly: v })} />
          </Row>
          <Row label="Threads" hint="Load : process : save. Higher can be faster but uses more memory.">
            <select aria-label="Threads" value={settings.threads} onChange={e => set({ threads: e.target.value })}
              className="h-9 rounded-lg border border-line bg-panel px-2.5 text-sm">
              {['1:1:1', '1:2:2', '2:2:2', '2:4:4'].map(t => <option key={t} value={t}>{t}{t === '1:2:2' ? ' (default)' : ''}</option>)}
            </select>
          </Row>
        </Card>

        <Card title="Output">
          <Row label="Save upscaled images" hint={settings.outputDir ? <span className="break-all">{settings.outputDir}</span> : 'Next to the original, with “_upscaled” added to the name.'}>
            <div className="flex gap-2">
              {settings.outputDir && <Button variant="ghost" onClick={() => set({ outputDir: null })}>Use original folder</Button>}
              <Button onClick={chooseOutput}><Icon name="folder" size={16} />Choose…</Button>
            </div>
          </Row>
        </Card>

        <Card title="Upscale models">
          {models && (['photo', 'anime'] as ModelId[]).map(m => (
            <Row key={m} label={m === 'photo' ? 'General photo (best quality)' : 'Anime / illustration'} hint={models.installed[m] ? 'Installed, works offline.' : `One-time ${models.sizeMb} MB download (both models together).`}>
              {models.installed[m] ? <span className="text-xs text-ok font-medium">Installed</span>
                : models.download.state === 'downloading' ? <span className="text-xs tabular-nums">{Math.round(models.download.progress * 100)}%</span>
                : <Button onClick={() => api.downloadModels()}><Icon name="download" size={16} />Download</Button>}
            </Row>
          ))}
        </Card>

        <Card title="Sort by person">
          <Row label="Face-match strictness" hint="0.34 is the tested default. Stricter keeps look-alikes apart but splits one person into several groups sooner; looser does the reverse. Applies the next time you scan a folder (scanning again is quick: only new photos are read).">
            <div className="flex items-center gap-2 text-xs text-muted">
              Looser
              <input type="range" min={0.28} max={0.42} step={0.01} value={settings.sort.strictness} aria-label="Face-match strictness"
                onChange={e => setSort({ strictness: Number(e.target.value) })} className="w-32" />
              Stricter
            </div>
          </Row>
          <Row label="Minimum face size" hint="Smaller faces (background people, crowds) are ignored.">
            <select aria-label="Minimum face size" value={settings.sort.minFaceSize} onChange={e => setSort({ minFaceSize: Number(e.target.value) })}
              className="h-9 rounded-lg border border-line bg-panel px-2.5 text-sm">
              {[24, 32, 40, 60, 80].map(v => <option key={v} value={v}>{v} px{v === 40 ? ' (default)' : ''}</option>)}
            </select>
          </Row>
          <Row label="Minimum photos per person" hint="People with fewer photos go to an “Unsorted” folder.">
            <select aria-label="Minimum photos per person" value={settings.sort.minPhotos} onChange={e => setSort({ minPhotos: Number(e.target.value) })}
              className="h-9 rounded-lg border border-line bg-panel px-2.5 text-sm">
              {[1, 2, 3, 5, 10].map(v => <option key={v} value={v}>{v}{v === 2 ? ' (default)' : ''}</option>)}
            </select>
          </Row>
          <Row label="Move photos without faces to “No faces”" hint="Off: they stay where they are.">
            <Toggle label="No faces folder" checked={settings.sort.noFacesFolder} onChange={v => setSort({ noFacesFolder: v })} />
          </Row>
          <Row label="Saved face data" hint={`Face fingerprints and thumbnails, kept only on this computer${faceBytes != null ? ` (${fmtBytes(faceBytes)})` : ''}. Deleting it does not touch your photos.`}>
            {confirmDelete ? (
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setConfirmDelete(false)}>Cancel</Button>
                <Button variant="danger" onClick={async () => {
                  setConfirmDelete(false);
                  try { await api.sort.deleteData(); setFaceBytes(0); setNote('Face data deleted.'); } catch (e) { setNote(errorText(e)); }
                }}>Delete</Button>
              </div>
            ) : <Button variant="danger" disabled={!faceBytes} onClick={() => setConfirmDelete(true)}>Delete face data</Button>}
          </Row>
          {note && <div className="text-xs text-muted">{note}</div>}
        </Card>

        <Card title="Image Generator">
          <Row label="Model" hint={gen ? (gen.installed ? `${gen.modelName} is installed (${fmtBytes(gen.bytes)}). It works offline.` : `Not downloaded. The Image Generator tab downloads it once (${fmtBytes(gen.bytes)}).`) : ''}>
            {gen?.installed && (confirmGen ? (
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setConfirmGen(false)}>Cancel</Button>
                <Button variant="danger" onClick={async () => { setConfirmGen(false); await api.gen.remove(); setGen(await api.gen.status()); }}>Remove</Button>
              </div>
            ) : <Button variant="danger" onClick={() => setConfirmGen(true)}>Remove the model</Button>)}
          </Row>
          <Row label="Describe a picture" hint={desc ? (desc.installed ? `${desc.modelName} is installed (${fmtBytes(desc.bytes)}).` : `Not downloaded. “Describe a picture…” downloads it once (${fmtBytes(desc.bytes)}).`) : ''}>
            {desc?.installed && <Button variant="danger" onClick={async () => { await api.describe.remove(); setDesc(await api.describe.status()); }}>Remove</Button>}
          </Row>
          <Row label="Save generated images in" hint={gen?.outputDir ?? ''}>
            <Button onClick={async () => { if (await api.gen.chooseFolder()) { onSettings(await api.getSettings()); setGen(await api.gen.status()); } }}><Icon name="folder" size={15} />Change…</Button>
          </Row>
        </Card>

        <Card title="Upscaling folders">
          <Row label="Skip images already upscaled" hint="When a folder job is run again, images that already have an “_upscaled” file are skipped, so an interrupted job just continues.">
            <Toggle label="Skip images already upscaled" checked={settings.skipExisting} onChange={v => set({ skipExisting: v })} />
          </Row>
        </Card>

        {/* 1.2.1 */}
        <Card title="Playing videos">
          <Row label="Small player when you change tabs" hint="A video playing in Videos or Library keeps playing in a small player in a corner. Drag it to another corner, drag its inner corner to resize it, and double-click it to go back to the video.">
            <Toggle label="Small player when you change tabs" checked={settings.miniPlayer !== false} onChange={v => set({ miniPlayer: v })} />
          </Row>
          <Row label="Small window when PixHaven is minimised" hint="Minimising PixHaven while a video plays moves it into a small window on the desktop, on top of other apps. Opening PixHaven again brings it back.">
            <Toggle label="Small window when PixHaven is minimised" checked={!!settings.pipOnMinimize} onChange={v => set({ pipOnMinimize: v })} />
          </Row>
        </Card>

        {/* 1.2.2 (PIX-5) */}
        <PortfolioCard />

        <Card title="Media library">
          <Row label="Show system folders" hint="Windows, Program Files, AppData, the Recycle Bin and hidden folders. Off keeps the library to your own files.">
            <Toggle label="Show system folders" checked={settings.library.showSystem} onChange={v => set({ library: { ...settings.library, showSystem: v } })} />
          </Row>
          <Row label="Thumbnail cache" hint={<>Thumbnails are kept so folders open instantly next time (up to about 2 GB; the oldest are dropped first). {thumbBytes !== null && <>Now using <b>{fmtBytes(thumbBytes)}</b>.</>}</>}>
            <HoldButton disabled={!thumbBytes} className="h-9 px-3.5 rounded-lg border border-line bg-panel text-sm font-medium disabled:opacity-50" holdLabel="Hold to clear the thumbnail cache"
              onConfirm={async () => { await api.lib.clearCache(); setThumbBytes(await api.lib.cacheSize()); }}>Clear (hold)</HoldButton>
          </Row>
        </Card>

        <WatchedSettings />

        <LabelsSettings />

        <HiddenSettings />

        <ShortcutsSettings />


        <Card title="Updates">
          <Row label={`Version ${version}`} hint={
            upd.state === 'not-configured' ? 'Automatic updates switch on once releases are published on GitHub.'
            : upd.state === 'checking' ? 'Checking…' : upd.state === 'latest' ? 'You have the latest version.'
            : upd.state === 'downloading' ? `Downloading version ${upd.version}… ${Math.round((upd.progress ?? 0) * 100)}%`
            : upd.state === 'ready' ? `Version ${upd.version} is ready to install.` : upd.state === 'error' ? `Couldn't check: ${upd.error}` : 'Checks for a new version and offers to install it.'}>
            {upd.state === 'ready'
              ? <Button variant="primary" onClick={() => api.installUpdate()}>Restart and update</Button>
              : <Button disabled={upd.state === 'checking' || upd.state === 'downloading' || upd.state === 'not-configured'} onClick={async () => setUpd(await api.checkUpdates())}>Check for updates</Button>}
          </Row>
        </Card>

        <Card title="Help">
          <Row label="Logs" hint="Send these when reporting a problem.">
            <Button onClick={() => api.openLogs()}><Icon name="external" size={16} />Open logs folder</Button>
          </Row>
        </Card>

        <Card title={`About PixHaven ${version}`}>
          <p className="text-sm text-muted">Offline AI image upscaler. Uses Real-ESRGAN models through realesrgan-ncnn-vulkan. Open-source components and their licences:</p>
          <div className="divide-y divide-[var(--border)] rounded-lg border border-line">
            {licences.map(l => (
              <div key={l.name}>
                <button onClick={() => setOpenLicence(openLicence === l.name ? null : l.name)} className="w-full text-left px-3 h-9 text-sm hover:bg-panel-2 flex items-center">
                  <span className="flex-1">{l.name}</span><span className="text-xs text-muted">{openLicence === l.name ? 'Hide' : 'Show'}</span>
                </button>
                {openLicence === l.name && <pre className="selectable px-3 pb-3 text-xs text-muted whitespace-pre-wrap max-h-60 overflow-auto">{l.text}</pre>}
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

/** v2.10 Hidden items: the password, and locking. Hiding is done on the items themselves (Library, Photos, labels). */
function HiddenSettings() {
  const p = usePrivacy();
  return (
    <Card title="Hidden items">
      <Row label="Password" hint={p.hasPassword
        ? <>Hidden: {p.items} folder{p.items === 1 ? '' : 's'} or file{p.items === 1 ? '' : 's'}, {p.labels} label{p.labels === 1 ? '' : 's'}. They stay out of every PixHaven screen until you unlock them, and lock again when PixHaven closes. The files are not changed: File Explorer still shows them.</>
        : 'Select folders, photos or videos in the Library or Photos and press Hide, or hide a label in Manage labels. PixHaven asks for a password the first time.'}>
        <div className="flex gap-2">
          {!p.hasPassword && <Button onClick={() => void askPassword('create')}>Set password</Button>}
          {p.hasPassword && <Button onClick={() => void toggleLock()}><Icon name={p.unlocked ? 'lock' : 'unlock'} size={15} />{p.unlocked ? 'Lock now' : 'Unlock'}</Button>}
          {p.hasPassword && <Button onClick={() => void askPassword('change')}>Change</Button>}
          {p.hasPassword && <Button variant="danger" onClick={() => void askPassword('remove')}>Remove</Button>}
        </div>
      </Row>
    </Card>
  );
}

/** 1.2.2 (PIX-5): where People Portfolio's backups are, and which folder here each of its photo folders is. */
function PortfolioCard() {
  const [st, setSt] = useState<PortfolioStatus | null>(null);
  useEffect(() => { void api.portfolio.status().then(setSt); }, []);
  const chooseDir = async () => { const d = await api.openFolder('Choose the folder People Portfolio backs up to'); if (d) setSt(await api.portfolio.setDir(d)); };
  const chooseFor = async (f: PortfolioFolder) => { const d = await api.openFolder(`Where is “${f.name || 'this folder'}” on this PC?`); if (d) setSt(await api.portfolio.setFolder(f.id, d)); };
  return (
    <Card title="People Portfolio">
      <Row label="Backup folder" hint={<>When a video’s label is the name of someone in People Portfolio, their details and photo show on the watch page. PixHaven reads the newest automatic backup (people-backup-….json) that People Portfolio writes to this folder, and never changes it.{st?.file && <> Read <b>{st.people.toLocaleString()} people</b> from {st.file.split(/[\\/]/).pop()}{st.exportedAt ? `, saved ${new Date(st.exportedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : ''}.</>}</>}>
        <div className="flex items-center gap-2">
          {st?.dir && <Button variant="ghost" onClick={async () => setSt(await api.portfolio.setDir(null))}>Stop</Button>}
          <Button onClick={() => void chooseDir()} data-testid="portfolio-dir">{st?.dir ? 'Change…' : 'Choose…'}</Button>
        </div>
      </Row>
      {st?.dir && <div className="text-xs text-muted break-all -mt-1" data-testid="portfolio-dir-path">{st.dir}</div>}
      {st?.error && <Notice tone="warn">{st.error}</Notice>}
      {!!st?.folders.length && (
        <div className="space-y-2" data-testid="portfolio-folders">
          <div className="text-sm font-medium">Photo folders</div>
          <div className="text-xs text-muted">People Portfolio keeps its photos in folders it was given in the browser, which never says where they are. Show PixHaven each one once. Photos from Attic show by themselves; Google Drive photos show as initials.</div>
          {st.folders.map(f => (
            <div key={f.id} className="flex items-center gap-3 rounded-lg border border-line bg-panel-2 px-3 py-2" data-portfolio-folder={f.name || f.id}>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium truncate">{f.name || 'A folder without a name'} <span className="text-xs text-muted font-normal">· {f.photos} photo{f.photos === 1 ? '' : 's'} used</span></div>
                <div className="text-xs text-muted truncate">{f.path ?? (f.suggested ? `Found in your library: ${f.suggested}` : 'Not matched yet')}</div>
              </div>
              {!f.path && f.suggested && <Button className="!h-8" variant="primary" onClick={async () => setSt(await api.portfolio.setFolder(f.id, f.suggested))}>Use this</Button>}
              <Button className="!h-8" variant="ghost" onClick={() => void chooseFor(f)}>{f.path ? 'Change…' : 'Choose…'}</Button>
              {f.path && <Button className="!h-8" variant="ghost" onClick={async () => setSt(await api.portfolio.setFolder(f.id, null))}>Clear</Button>}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-panel p-5 space-y-4">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4">
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium">{label}</div>
        {hint && <div className="text-xs text-muted mt-0.5 leading-relaxed">{hint}</div>}
      </div>
      {children}
    </div>
  );
}
