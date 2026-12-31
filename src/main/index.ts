// Electron main process: window, local-image protocol and IPC handlers.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, net, Notification, powerMonitor, protocol, shell } from 'electron';
import type { JobItem, JobUpdate, ModelDownload, PlayerCaps, Settings, TagFilter, UpscaleOptions, WatchQuery, CombineRequest, LabelInfo, MediaTags, ConvertOptions, ConvertResult, EditSpec, SlideFilter, MediaEntry, MixPick } from '@shared/types';
import { IMAGE_EXTENSIONS, liteOff } from '@shared/types';
import { getSettings, updateSettings, writeTurnedOn } from './settings';
import { detectGpu, hasDedicatedGpu } from './gpu-detect';
import { cleanTemp, inspectImage, quickSize, saveResult, scanFolder, UpscaleJob, friendlyError, isImageFile, setGpuWorks } from './upscale-job';
import { log, logDir } from './logger';
import { resourcesDir } from './engine';
import { queue } from './queue';
import { modelStatus, downloadQualityModels, DOWNLOAD_MB } from './models';
import { initUpdater, checkForUpdates, updateStatus, installUpdate } from './updater';
import * as sort from './sort-service';
import * as tidy from './tidy-service';
import * as library from './library-service';
import * as player from './player-service';
import * as tags from './tags-service';
import * as watch from './watch-service';
import { guardWindow } from './window-guard';
import * as portfolio from './portfolio-service';
import * as portfolioSend from './portfolio-send';
import * as portfolioVideos from './portfolio-videos';
import * as privacy from './privacy';
import * as wallpaper from './wallpaper-service';
import * as convert from './convert-service';
import { SEARCH_LIMIT } from './library/browse';
import { mediaKind, LIB_IMAGE_EXTENSIONS, LIB_VIDEO_EXTENSIONS } from '@shared/types';
import { moveAppData } from './app-data-move';
import { fileDetails } from './library/details';
import * as attic from './attic-service';
import * as videoFaces from './video-faces-service';
import * as videoDupes from './video-dupes-service';
import { isAttic } from './attic/client';
import * as stats from './stats';
import { removeRetired } from './retired';
import * as playDoctor from './play-doctor';

protocol.registerSchemesAsPrivileged([{ scheme: 'clearup', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);
/** 1.2.3 (PIX-9): videos are marked shareable with the app's own page, so Clear view can draw them through WebGL. */
async function shareable(r: Response | Promise<Response>): Promise<Response> {
  const res = await r;
  const headers = new Headers(res.headers);
  headers.set('Access-Control-Allow-Origin', '*');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

// Dev/test only: a separate app-data folder, e.g. to act as a second laptop in the labels export/import test.
if (!app.isPackaged && process.env.CLEARUP_USER_DATA) app.setPath('userData', process.env.CLEARUP_USER_DATA);
// Renamed from ClearUp (0.6.0): its app data moves to the new name once (not for the self-test, which only checks).
else if (!process.argv.includes('--selftest')) {
  const old = path.join(app.getPath('appData'), 'ClearUp');
  const r = moveAppData(old, app.getPath('userData'));
  if (r.moved || r.error) log(r.error ? 'warn' : 'info', `App data from ${old}: ${r.error ?? `moved${r.left.length ? `, left behind: ${r.left.join(', ')}` : ''}`}`);
}

/** Command-line mode: "PixHaven.exe --cli <command> …" (the pixhaven.cmd launcher adds --cli). No window. */
const cliAt = process.argv.indexOf('--cli');
if (cliAt > 0) {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('log-level', '3');       // keep Chromium's own messages out of the terminal
} else if (!app.requestSingleInstanceLock()) app.quit();

let win: BrowserWindow | null = null;
const jobs = new Map<string, { job: UpscaleJob; queueId: string }>();
const jobOpts = new Map<string, UpscaleOptions>();
const send = (channel: string, payload: unknown) => { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); };

/** "--sort <folder>" comes from the Explorer right-click menu (installed by the setup program). */
const sortArg = (argv: string[]) => { const i = argv.indexOf('--sort'); return i >= 0 && argv[i + 1] ? argv[i + 1] : null; };
let pendingSort = sortArg(process.argv);
let guard: ReturnType<typeof guardWindow> | null = null;      // 1.2.6: sees to it that the window opens

function createWindow(attempt = 0): BrowserWindow {
  const made = win = new BrowserWindow({
    width: 1240, height: 820, minWidth: 920, minHeight: 640,
    title: 'PixHaven', show: false, autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f1115' : '#f6f7f9',
    icon: path.join(resourcesDir(), 'icon.png'),
    webPreferences: { preload: path.join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true },
  });
  win.setMenu(null);
  // Links open in the default browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => e.preventDefault());
  // 1.2.1: minimised while a video plays → it carries on in a small window on the desktop (picture-in-picture, which
  // needs a user gesture: executeJavaScript's userGesture flag stands in for it). Back on screen, it comes back in.
  // 1.2.8 (PIX-25): at once when labels just changed; otherwise at most every 10 minutes (new people there), so turning
  // to another window does not keep a disk awake.
  win.on('blur', () => { if (countTimer || Date.now() - countedAt > 600_000) setImmediate(countVideosNow); });
  win.on('minimize', () => { if (getSettings().pipOnMinimize) win?.webContents.executeJavaScript('window.__pixhavenPip?.(true)', true).catch(() => {}); });
  win.on('restore', () => { win?.webContents.executeJavaScript('window.__pixhavenPip?.(false)', true).catch(() => {}); });
  if (!app.isPackaged) {
    win.webContents.on('before-input-event', (_e, input) => { if (input.key === 'F12') win?.webContents.toggleDevTools(); });
  }
  // Dev-only: windows that never load, as a stuck page process looks (tests/e2e-126.mjs).
  if (!app.isPackaged && attempt < Number(process.env.CLEARUP_TEST_STUCK ?? 0)) return made;
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else win.loadFile(path.join(__dirname, '../renderer/index.html'));
  // Dev-only: CLEARUP_E2E=<script> drives the UI for automated end-to-end checks (tests/e2e*.mjs).
  if (!app.isPackaged && process.env.CLEARUP_E2E) {
    const w = win;
    w.webContents.once('did-finish-load', () => {
      import(pathToFileURL(process.env.CLEARUP_E2E!).href).then(m => m.default(w, app)).catch(e => { log('error', 'e2e', e); app.exit(1); });
    });
  }
  return made;
}

/** 1.2.6: the window did not open after three attempts: PixHaven starts again by itself, once. */
function restartOnce(): void {
  if (process.argv.includes('--window-retry')) {
    dialog.showErrorBox('PixHaven could not open its window', 'Please restart the computer and open PixHaven again. Your photos, videos and labels are not affected.');
    app.exit(1);
    return;
  }
  app.relaunch({ args: [...process.argv.slice(1), '--window-retry'] });
  app.quit();
}

app.on('second-instance', (_e, argv) => {
  guard?.wake();
  const folder = sortArg(argv);
  if (folder) send('open:sort', folder);
});

/** "PixHaven.exe --selftest <out.json>": GPU check + one real upscale, no window. For install checks and support. */
async function selfTest(outFile: string): Promise<void> {
  const report: Record<string, unknown> = { version: app.getVersion() };
  try {
    const sharp = (await import('sharp')).default;
    report.gpu = await detectGpu();
    if (process.argv.includes('--with-download')) {
      const t0 = Date.now();
      await downloadQualityModels(() => {});
      report.download = { seconds: (Date.now() - t0) / 1000 };
    }
    report.models = modelStatus();
    const input = path.join(app.getPath('temp'), 'clearup-selftest.png');
    await sharp({ create: { width: 64, height: 48, channels: 3, background: '#3a6' } }).png().toFile(input);
    const settings = { ...getSettings(), cpuOnly: process.argv.includes('--cpu') };
    const job = new UpscaleJob([{ path: input, width: 64, height: 48 }],
      { size: { kind: 'scale', factor: 2 }, model: 'fast', format: 'png', jpgQuality: 90 }, settings, 'single', () => {});
    await job.run();
    const item = job.items[0];
    report.upscale = { cpu: settings.cpuOnly, state: item.state, error: item.error, size: `${item.outWidth}x${item.outHeight}`, seconds: item.seconds };
    // Face scan worker (ONNX models) on a folder with one generated photo.
    const dir = path.join(app.getPath('temp'), 'clearup-selftest-sort');
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
    await sharp({ create: { width: 320, height: 240, channels: 3, background: '#89a' } }).jpeg().toFile(path.join(dir, 'test.jpg'));
    const t = Date.now();
    const scan = await sort.scanFolder(dir, { scan: () => {} });
    const r = await scan.done;
    const st = await sort.folderStatus(dir);
    report.faceScan = { ok: st.scannedImages === 1, scanned: st.scannedImages, seconds: (Date.now() - t) / 1000, folderId: r.folderId };
    // Media library: the bundled FFmpeg makes a short video, and the thumbnail cache reads it back.
    library.init(() => {});
    const { execFileSync } = await import('node:child_process');
    const { ThumbCache } = await import('./library/thumbs');
    const clip = path.join(dir, 'clip.mp4');
    const ff = path.join(resourcesDir(), 'bin', process.platform === 'win32' ? 'win' : 'linux', 'ffmpeg', ...(process.platform === 'win32' ? ['ffmpeg.exe'] : ['bin', 'ffmpeg']));
    execFileSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=10:duration=2', '-c:v', 'mpeg4', clip], { windowsHide: true });
    const cs = fs.statSync(clip);
    const info = await new ThumbCache(path.join(dir, 'library-cache')).make({ path: clip, size: cs.size, mtime: cs.mtimeMs });
    report.library = { ok: !!info.thumb && Math.round(info.duration ?? 0) === 2, size: `${info.width}x${info.height}`, error: info.error };
    // Video player: the on-the-fly conversion path (MPEG-4 Part 2 is not played directly) with this machine's encoder.
    const P = await import('./library/player');
    const probe = await P.probeMedia(clip);
    const plan = P.planPlayback(probe, { hevc: true, av1: true, mkv: true }, 0, 'mp4');
    const encoder = await P.pickEncoder();
    const converted = path.join(dir, 'converted.mp4');
    const args = P.streamArgs(clip, probe, 'transcode', 0.5, 0, encoder);
    args[args.length - 1] = converted;
    execFileSync(ff, ['-y', ...args], { windowsHide: true });
    const out = await P.probeMedia(converted);
    report.player = { ok: plan.mode === 'transcode' && out.video?.codec === 'h264' && Math.abs(out.duration - 1.5) < 0.3, encoder, mode: plan.mode };
    // Labels and stars: tag the clip in a scratch database, export, import into a fresh one.
    const { TagStore } = await import('./library/tags');
    const a = new TagStore(path.join(dir, 'labels-a.db')), b = new TagStore(path.join(dir, 'labels-b.db'));
    await a.addLabel([{ path: clip, size: cs.size, mtime: cs.mtimeMs }], 'Self-test');
    await a.setStars([{ path: clip, size: cs.size, mtime: cs.mtimeMs }], 4);
    const imp = await b.importData(a.exportData());
    const back = b.tagsFor([clip])[clip];
    report.labels = { ok: imp.applied === 1 && back?.stars === 4 && back.labels.length === 1 };
    a.close(); b.close();
    // v2.1: ExifTool writes stars and a label into a copy of the clip (TAG-08); the watched-folder index finds it.
    const { writeTags, readTags } = await import('./library/xmp');
    const tagged = path.join(dir, 'tagged.mp4');
    fs.copyFileSync(clip, tagged);
    const w = await writeTags(tags.exiftool(), [{ file: tagged, stars: 4, labels: ['Self-test'], previous: [] }]);
    const rt = await readTags(tags.exiftool(), tagged).catch(() => ({ rating: 0, subject: [] as string[] }));
    report.writeFiles = { ok: w[0].ok && rt.rating === 4 && rt.subject.includes('Self-test'), error: w[0].error };
    // v2.2: reading them back (stay-open ExifTool), and people written into a photo by Sort by person.
    const { TagReader } = await import('./library/file-tags');
    const { writePeople } = await import('./library/xmp');
    const photo = path.join(dir, 'test.jpg');
    const wp = await writePeople(tags.exiftool(), [{ file: photo, add: ['Person 1', 'Person 2'], remove: [] }]);
    const tr = new TagReader(tags.exiftool());
    const got = await tr.read([tagged, photo]);
    tr.stop();
    report.readFiles = { ok: wp[0].ok && got.get(tagged)?.stars === 4 && !!got.get(tagged)?.labels.includes('Self-test') && got.get(photo)?.people.join() === 'Person 1,Person 2' };
    const { MediaIndex } = await import('./library/media-index');
    const ix = new MediaIndex(path.join(dir, 'index.db'));
    await ix.scan(ix.addRoot(dir));
    report.index = { ok: ix.query({ text: 'tagged' }).total === 1 };
    ix.close();
    report.ok = item.state === 'done' && item.outWidth === 128 && st.scannedImages === 1 && (report.readFiles as { ok: boolean }).ok
      && (report.library as { ok: boolean }).ok && (report.player as { ok: boolean }).ok && (report.labels as { ok: boolean }).ok
      && (report.writeFiles as { ok: boolean }).ok && (report.index as { ok: boolean }).ok;
  } catch (e) {
    report.ok = false; report.error = String((e as Error).stack ?? e);
  }
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2));
}

/** First run (installer section of the doc): a 2-second test upscale decides GPU vs CPU and low-spec mode. */
async function firstRunCheck(gpu: Awaited<ReturnType<typeof detectGpu>>): Promise<void> {
  if (!gpu.ok) { setGpuWorks(false); log('warn', 'No Vulkan GPU: upscaling will run on the CPU'); }
  if (getSettings().firstRunDone || !gpu.ok) { if (!getSettings().firstRunDone) updateSettings({ firstRunDone: true }); return; }
  const sharp = (await import('sharp')).default;
  const input = path.join(app.getPath('temp'), 'clearup-firstrun.png');
  await sharp({ create: { width: 256, height: 256, channels: 3, background: '#7a9' } }).png().toFile(input);
  const job = new UpscaleJob([{ path: input, width: 256, height: 256 }],
    { size: { kind: 'scale', factor: 4 }, model: 'fast', format: 'png', jpgQuality: 90 }, getSettings(), 'single', () => {});
  await job.run();
  const it = job.items[0];
  const slow = (it.seconds ?? 99) > 2;
  log('info', `First-run test: ${it.state} in ${it.seconds?.toFixed(2)} s`);
  if (it.state !== 'done') { setGpuWorks(false); updateSettings({ cpuOnly: true }); }
  const s = getSettings();
  if (s.lowSpecAuto && slow && !s.lowSpec) updateSettings({ lowSpec: true, tileSize: 192 });
  updateSettings({ firstRunDone: true });
}

app.whenReady().then(async () => {
  log('info', `PixHaven ${app.getVersion()} starting (${process.platform} ${process.arch}, packaged=${app.isPackaged})`);
  if (cliAt > 0) {
    const { runCli } = await import('./cli');
    const code = await runCli(process.argv.slice(cliAt + 1));
    cleanTemp(true);
    app.exit(code);
    return;
  }
  const st = process.argv.indexOf('--selftest');
  if (st > 0) { await selfTest(process.argv[st + 1] ?? path.join(app.getPath('temp'), 'clearup-selftest.json')); cleanTemp(true); app.exit(0); return; }
  cleanTemp();
  nativeTheme.themeSource = getSettings().theme;
  setTimeout(() => void removeRetired(app.getPath('userData')), 15_000);   // 1.2.5: the Image Generator's leftovers

  // clearup://img/<encoded path> serves local photos to the UI (images only);
  // clearup://thumb/… and clearup://preview/… serve the media library's cached thumbnails and viewer pictures.
  protocol.handle('clearup', req => {
    const url = new URL(req.url);
    // Video player: the file itself (with byte ranges for seeking), or an FFmpeg stream for other formats.
    if (url.host === 'media') {
      const p = decodeURIComponent(url.pathname.slice(1));
      if (isAttic(p) && mediaKind(p) === 'video') return shareable(attic.serve(req, p));   // 1.0.7: from Attic, byte ranges passed through
      return mediaKind(p) === 'video' && path.isAbsolute(p) ? shareable(player.serveFile(req, p)) : new Response('Not found', { status: 404 });
    }
    if (url.host === 'stream') return shareable(player.serveStream(url));
    if (url.host === 'thumb' || url.host === 'preview') {
      const f = library.cacheFile(url.host, url.pathname.slice(1));
      return f ? net.fetch(pathToFileURL(f).toString()) : new Response('Not found', { status: 404 });
    }
    const p = decodeURIComponent(url.pathname.slice(1));
    if (isAttic(p) && mediaKind(p) === 'image') return attic.serve(req, p);
    if (!(isImageFile(p) || mediaKind(p) === 'image') || !path.isAbsolute(p)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(p).toString());
  });
  library.init(info => send('lib:thumb', info));
  // 1.0.7: Attic, the home file server
  attic.init();
  attic.setHooks(s => send('attic:status', s), t => send('attic:transfer', t));
  videoFaces.setOnUpdate(v => send('videoFaces:update', v));   // 1.0.8: people in a video
  setTimeout(() => void attic.status(), 2000);
  // v2.1: watched folders, labels following files moved inside them, and (optionally) writing labels into files.
  tags.setOnMoved((from, to) => watch.moved(from, to));
  tags.setWriteHooks(p => player.isOpen(p), s => send('tags:writeStatus', s));
  tags.setOnFromFiles(paths => { send('tags:fromFiles', paths); countVideosSoon(); });
  tags.setOnLabelsChanged(() => send('tags:fromFiles', []));   // 1.0.6: label list again (who made each one)
  privacy.setOnChange(s => send('privacy:changed', s));
  tags.setAfterImport(() => void tags.relinkFromIndex(s => watch.bySize(s)).then(n => { if (n) send('watch:changed', { dirs: [], added: 0, removed: 0, relinked: n }); }));
  watch.init(s => send('watch:status', s), c => send('watch:changed', c));
  // Labels changed just before PixHaven was last closed reach their files now.
  if (!writeTurnedOn && !process.argv.includes('--selftest')) setTimeout(() => { const n = tags.writeUnwritten(); if (n) log('info', `Writing labels left over from last time into ${n} file(s)`); }, 3000);
  // 0.7: labels are kept in the files from now on — the ones already given go in once, in the background.
  if (writeTurnedOn && !process.argv.includes('--selftest')) setTimeout(() => { const n = tags.setWriteToFiles(true); log('info', `Writing labels into files switched on: ${n} file(s) queued`); }, 15_000);

  // 1.2.6: watched folders are looked at once the window is open: that work can keep the main process and a disk busy.
  guard = guardWindow({ make: createWindow, shown: () => watch.start(), giveUp: restartOnce, log: t => log('info', t), limit: process.env.CLEARUP_TEST_STUCK ? 4 : undefined });
  // 1.2.0: time in PixHaven for the Home dashboard (window in front, computer in use).
  stats.startClock(() => !!win && !win.isDestroyed() && win.isVisible() && win.isFocused() && !win.isMinimized() && powerMonitor.getSystemIdleTime() < stats.awayAfter);
  queue.onChange(items => send('queue:update', items));
  powerMonitor.on('on-battery', () => send('power:update', { onBattery: true }));
  powerMonitor.on('on-ac', () => send('power:update', { onBattery: false }));
  // 1.1.2: on battery the daily full check of a watched drive and the face search by itself wait (the rest runs at low
  // priority, so a folder you add is still checked).
  applyLite();
  initUpdater(s => send('update:status', s));
  // Phase C: one backup of library.db a day (last 7 kept).
  setTimeout(() => tags.dailyBackup(), 20_000);
  // 1.0.6: who made the labels from before 1.0.6 (once; again later for labels whose drive wasn't connected).
  if (!process.argv.includes('--selftest')) { setTimeout(() => void tags.classifyLabels(), 25_000); setInterval(() => void tags.classifyLabels(), 30 * 60_000); }
  setInterval(() => tags.dailyBackup(), 6 * 3600_000);
  if (!process.argv.includes('--selftest')) setTimeout(countVideosNow, 30_000);
  detectGpu().then(async gpu => { applyAutoLowSpec(gpu); await firstRunCheck(gpu); })
    .catch(e => log('error', 'GPU detection failed', e));
});

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { for (const j of jobs.values()) j.job.cancel(); sort.cancelScan(); });
// Labels changed in the last moments still go into their files before PixHaven closes.
let flushedOnQuit = false;
app.on('before-quit', e => {
  if (flushedOnQuit || !tags.hasPendingWrites()) return;
  e.preventDefault();
  flushedOnQuit = true;
  player.closeAll();     // a video still open in the player would otherwise keep its labels waiting until next time
  void tags.flushNow().catch(() => {}).finally(() => app.quit());
});
app.on('quit', () => { cleanTemp(true); watch.close(); tags.close(); });

/** GEN-04: low-spec mode follows the GPU until the user sets it themselves. */
function applyAutoLowSpec(gpu: Awaited<ReturnType<typeof detectGpu>>): void {
  const s = getSettings();
  const want = !hasDedicatedGpu(gpu);
  if (s.lowSpecAuto && s.lowSpec !== want) updateSettings({ lowSpec: want, tileSize: want ? 192 : 0 });
  setGpuWorks(gpu.ok);
}

const notifyDone = (title: string, body: string) => {
  // GEN-10: tell the user when a long job ends while the window is in the background.
  if (!win?.isFocused() && Notification.isSupported()) new Notification({ title, body }).show();
};

// ---------- IPC ----------
const handle = (channel: string, fn: (...args: any[]) => unknown) =>
  ipcMain.handle(channel, async (_e, ...args) => {
    // v2.9: a handler that holds the main process for long makes Windows call PixHaven "Not Responding": noted in the log.
    const t = performance.now();
    let sync = 0;
    try {
      const r = fn(...args);
      if (COUNT_AFTER.test(channel)) countVideosSoon();
      sync = performance.now() - t;
      return await r;
    } catch (e) { log('error', `${channel} failed`, e); throw new Error(friendlyError(e)); }
    finally { if (sync > 300) log('warn', `${channel} held the app for ${Math.round(sync)} ms`); }
  });

handle('app:info', async () => {
  const gpu = await detectGpu();
  applyAutoLowSpec(gpu);
  return { version: app.getVersion(), gpu, dedicated: hasDedicatedGpu(gpu), settings: getSettings(), onBattery: powerMonitor.isOnBatteryPower(), pendingSort };
});
handle('app:takePendingSort', () => { const p = pendingSort; pendingSort = null; return p; });
handle('gpu:detect', async () => {
  const gpu = await detectGpu(true);
  applyAutoLowSpec(gpu);
  return { gpu, dedicated: hasDedicatedGpu(gpu) };
});
handle('settings:get', () => getSettings());
/** 1.1.2 Light mode: what is switched off stops its background work. */
function applyLite(): void {
  const s = getSettings();
  watch.setEnabled(!liteOff(s, 'watch'));
  attic.setEnabled(!liteOff(s, 'attic'));
  tags.holdWrites(liteOff(s, 'writeTags'));
}
handle('watch:pauseUser', (on: boolean) => watch.pause('user', on));
handle('watch:pausedBy', () => watch.pausedReasons());   // 1.1.2: "Pause" on the background note
handle('settings:set', (patch: Partial<Settings>) => {
  if (patch.theme) nativeTheme.themeSource = patch.theme;
  // These are changed only through their own actions (location, watched folders, write-into-files); the UI's copy of
  // the library settings may be older, so it must never put back an old value.
  if (patch.library) {
    const cur = getSettings().library;
    patch = { ...patch, library: { ...patch.library, dbPath: cur.dbPath, watched: cur.watched, writeToFiles: cur.writeToFiles } };
  }
  const s = updateSettings(patch);
  if (patch.lite) applyLite();
  return s;
});
handle('power:get', () => ({ onBattery: powerMonitor.isOnBatteryPower() }));

const imageFilter = { name: 'Images', extensions: IMAGE_EXTENSIONS };
handle('dialog:openImages', async () => {
  const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'], filters: [imageFilter] });
  return r.canceled ? [] : r.filePaths;
});
// 1.0.7: photos and videos to send to Attic
handle('dialog:openMedia', async (title?: string) => {
  const r = await dialog.showOpenDialog(win!, { title, properties: ['openFile', 'multiSelections'], filters: [{ name: 'Photos and videos', extensions: [...LIB_IMAGE_EXTENSIONS, ...LIB_VIDEO_EXTENSIONS] }, { name: 'All files', extensions: ['*'] }] });
  return r.canceled ? [] : r.filePaths;
});
handle('dialog:openFolder', async (title?: string) => {
  const r = await dialog.showOpenDialog(win!, { title, properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});

handle('path:kind', (p: string) => {
  try {
    const st = fs.statSync(p);
    return st.isDirectory() ? 'folder' : isImageFile(p) ? 'image' : 'other';
  } catch { return 'missing'; }
});
handle('image:inspect', (p: string) => inspectImage(p));
handle('image:size', (p: string) => quickSize(p));
handle('folder:scan', (p: string) => scanFolder(p));

// ---- upscaling, through the job queue ----
function startUpscale(files: { path: string; width: number; height: number }[], opts: UpscaleOptions, mode: 'single' | 'folder' | 'replace',
  label: string, onFinished?: (u: JobUpdate) => void | Promise<void>): string {
  const job = new UpscaleJob(files, opts, getSettings(), mode, u => {
    if (!u.finished) { send('job:update', u); return; }
    jobs.delete(u.jobId);
    stats.add('upscaled', u.items.filter(i => i.state === 'done').length);
    // The window hears "finished" only after the follow-up work (e.g. recording replaced photos) is done.
    void Promise.resolve(onFinished?.(u)).catch(e => log('warn', 'After upscaling', e)).finally(() => send('job:update', u));
  });
  job.announce(); // before queuing: a job with nothing to do can finish immediately
  jobOpts.set(job.id, opts);
  const q = queue.add('upscale', label, () => job.run(), () => job.cancel());
  jobs.set(job.id, { job, queueId: q.id });
  return job.id;
}
handle('job:start', async (req: { files: { path: string; width: number; height: number }[]; opts: UpscaleOptions; mode: 'single' | 'folder' | 'replace' }) => {
  updateSettings({ last: req.opts });
  const label = req.mode === 'single' ? `Upscale ${path.basename(req.files[0].path)}` : `Upscale ${req.mode === 'replace' ? 'and replace ' : ''}${req.files.length} images`;
  return startUpscale(req.files, req.opts, req.mode, label, async u => {
    if (req.mode === 'replace') await afterReplace(u);
    if (req.mode !== 'single') notifyDone('PixHaven: folder finished', `${u.items.filter(i => i.state === 'done').length} of ${u.total} images upscaled${req.mode === 'replace' ? ' and replaced' : ''}.`);
  });
});
/** Photos upscaled in place: face data and labels follow (BMP / TIFF ones have a new .png name). */
async function afterReplace(u: JobUpdate): Promise<void> {
  const done = u.items.filter(i => i.state === 'done' && i.output);
  await sort.afterUpscale(done.map(i => i.output!)).catch(() => {});
  const renamed = done.filter(i => i.output !== i.input).map(i => ({ from: i.input, to: i.output! }));
  await tags.afterSort(renamed, done.map(i => i.output!)).catch(() => {});
}
// v2.3 (Sort by person, optional): low-resolution photos upscaled in place — same format, originals to the Recycle Bin.
// Under 720 px on the long side 4×, otherwise 2×; the Photo model when it is downloaded, else Fast.
handle('sort:upscaleLow', (files: { path: string; width: number; height: number }[]) => {
  const groups = new Map<string, typeof files>();
  for (const f of files) {
    const ext = path.extname(f.path).toLowerCase();
    const format = ext === '.png' ? 'png' : ext === '.webp' ? 'webp' : 'jpg';
    const factor = Math.max(f.width, f.height) < 720 ? 4 : 2;
    const k = `${format}|${factor}`;
    groups.set(k, [...(groups.get(k) ?? []), f]);
  }
  const model = modelStatus().photo ? 'photo' : 'fast';
  const ids: string[] = [];
  for (const [k, list] of groups) {
    const [format, factor] = k.split('|');
    const opts: UpscaleOptions = { size: { kind: 'scale', factor: Number(factor) as 2 | 4 }, model, format: format as UpscaleOptions['format'], jpgQuality: 95 };
    ids.push(startUpscale(list, opts, 'replace', `Upscale and replace ${list.length} photo(s)`, async u => {
      await afterReplace(u);
      const done = u.items.filter(i => i.state === 'done');
      notifyDone('PixHaven: photos upscaled', `${done.length} of ${u.total} photos upscaled and replaced.`);
    }));
  }
  return ids;
});
handle('job:cancel', (jobId: string) => {
  const j = jobs.get(jobId);
  if (!j) return;
  j.job.cancel();
  if (queue.position(j.queueId) > 0) { queue.cancel(j.queueId); void j.job.run(); } // still waiting: finish it as cancelled now
});

handle('result:save', async (req: { jobId: string; itemId: string; item: JobItem; saveAs: boolean }) => {
  const opts = jobOpts.get(req.jobId) ?? getSettings().last;
  let chosen: string | undefined;
  if (req.saveAs) {
    const ext = opts.format === 'jpg' ? 'jpg' : opts.format;
    const base = path.basename(req.item.input, path.extname(req.item.input));
    const r = await dialog.showSaveDialog(win!, {
      defaultPath: path.join(getSettings().outputDir ?? path.dirname(req.item.input), `${base}_upscaled.${ext}`),
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (r.canceled || !r.filePath) return { ok: false };
    chosen = r.filePath;
  }
  return { ok: true, path: saveResult(req.item, opts, getSettings(), chosen) };
});

// ---- job queue ----
handle('queue:list', () => queue.list());
handle('queue:cancel', (id: string) => {
  const j = [...jobs.values()].find(x => x.queueId === id);
  if (j) { j.job.cancel(); if (queue.position(id) > 0) { queue.cancel(id); void j.job.run(); } return; }
  queue.cancel(id);
});

// ---- quality models (download on first use) ----
let modelDl: ModelDownload = { state: 'idle', progress: 0 };
handle('models:status', () => ({ installed: modelStatus(), download: modelDl, sizeMb: DOWNLOAD_MB }));
handle('models:download', async () => {
  if (modelDl.state === 'downloading') return;
  const abort = new AbortController();
  const update = (d: ModelDownload) => { modelDl = d; send('models:progress', d); };
  update({ state: 'downloading', progress: 0 });
  await queue.add('download', `Download quality models (${DOWNLOAD_MB} MB)`, async () => {
    try {
      await downloadQualityModels(p => update({ state: 'downloading', progress: p }), abort.signal);
      update({ state: 'done', progress: 1 });
    } catch (e) {
      update({ state: 'error', progress: 0, error: abort.signal.aborted ? 'Download cancelled.' : friendlyError(e) });
    }
  }, () => abort.abort()).done;
  return modelDl;
});

// ---- updates ----
handle('update:get', () => updateStatus());
handle('update:check', () => checkForUpdates());
handle('update:install', () => installUpdate());

// ---- sort by person ----
handle('sort:status', (root: string) => sort.folderStatus(root));
handle('sort:scan', async (root: string) => {
  const { queueId, done } = await sort.scanFolder(root, { scan: p => send('sort:progress', p) });
  done.then(r => {
    send('sort:scanned', r);
    if (!r.cancelled) notifyDone('PixHaven: scan finished', `${path.basename(root)} is ready to review.`);
  }).catch(e => send('sort:progress', { folder: root, phase: 'error', done: 0, total: 0, faces: 0, people: 0, error: friendlyError(e) }));
  return queueId;
});
/** 1.2.5 (PIX-20): folders already sorted by hand, one per person. */
handle('sort:learnPreview', async (root: string) => { const r = await sort.learnPreview(root); return { ...r, dirs: privacy.paths(r.dirs, d => d.dir) }; });
handle('sort:learn', async (root: string, dirs: string[]) => {
  const { queueId, done } = await sort.learnFolder(root, dirs, { scan: p => send('sort:progress', p) });
  done.then(r => {
    send('sort:scanned', r);
    if (r.learned) notifyDone('PixHaven: people learned', `${r.learned.people.length} people from their folders.`);
  }).catch(e => send('sort:progress', { folder: root, phase: 'error', done: 0, total: 0, faces: 0, people: 0, error: friendlyError(e) }));
  return queueId;
});
handle('sort:pause', (paused: boolean) => sort.pauseScan(paused));
handle('sort:cancel', () => sort.cancelScan());
handle('sort:regroup', (fid: number) => sort.regroup(fid, { scan: p => send('sort:progress', p) }));
handle('sort:review', (fid: number) => {
  const r = sort.review(fid);
  const p = (x: { path: string }) => x.path;
  return { ...r, people: privacy.paths(r.people, x => x.dir), cantRecognise: privacy.paths(r.cantRecognise, p), noFaces: privacy.paths(r.noFaces, p), lowRes: privacy.paths(r.lowRes, p) };
});
handle('sort:person', (pid: number) => privacy.paths(sort.personPhotos(pid), r => r.path));
handle('sort:merge', (from: number, into: number) => sort.mergePeople(from, into));
handle('sort:removeFace', (faceId: number) => sort.removeFace(faceId));
handle('sort:split', (pid: number, faceIds: number[]) => sort.splitPerson(pid, faceIds));
handle('sort:plan', (fid: number) => sort.makePlan(fid));
handle('sort:apply', async (fid: number) => {
  const r = await sort.applySort(fid, { apply: p => send('sort:apply-progress', p) });
  // Labels follow the moved photos; people were written into them, so their fingerprints are refreshed too.
  await tags.afterSort(r.moves ?? [], r.files ?? []).catch(e => log('warn', 'Updating labels after the sort failed', e));
  stats.add('sorted', r.moved);
  notifyDone('PixHaven: photos sorted', `${r.moved} moved${r.tagged ? `, ${r.tagged} group photos tagged for other people` : ''}.`);
  return r;
});
handle('sort:finish', (sortId: number) => sort.finishSort(sortId, { apply: p => send('sort:apply-progress', p) }).then(r => { stats.add('sorted', r.moved); return r; }));
handle('sort:undo', (sortId: number) => sort.undoSortJob(sortId, { apply: p => send('sort:apply-progress', p) }));
handle('sort:personFiles', (pid: number) => sort.personImagePaths(pid));
handle('sort:estimate', (root: string) => sort.estimateScan(root));
handle('sort:dataSize', () => sort.faceDataSize());
handle('sort:deleteData', () => sort.deleteFaceData());

// ---- tidy up: duplicates, blurry, by date or place ----
handle('tidy:status', (root: string) => tidy.tidyStatus(root));
handle('tidy:scan', (root: string) => {
  const { queueId, done } = tidy.scanTidy(root, { scan: p => send('tidy:progress', p) });
  done.then(r => send('tidy:scanned', r))
    .catch(e => send('tidy:progress', { folder: root, phase: 'error', done: 0, total: 0, faces: 0, people: 0, error: friendlyError(e) }));
  return queueId;
});
handle('tidy:results', (fid: number) => tidy.tidyResults(fid));
handle('tidy:organizePlan', (fid: number) => tidy.organizePlan(fid));
handle('tidy:setAsidePlan', (fid: number, kind: 'duplicates' | 'blurry', ids: number[]) => tidy.setAsidePlan(fid, kind, ids));
handle('tidy:apply', (fid: number) => tidy.applyTidy(fid, { apply: p => send('tidy:apply-progress', p) }).then(r => { stats.add('tidied', r.moved); return r; }));
handle('tidy:undo', (sortId: number) => sort.undoSortJob(sortId, { apply: p => send('tidy:apply-progress', p) }));
handle('tidy:trash', (fid: number, ids: number[]) => tidy.trashPhotos(fid, ids));

// ---- media library (v2.0 Phase A) ----
handle('lib:drives', () => library.drives());
// v2.10: everything listed for the window passes privacy (hidden folders, photos, videos and labels).
handle('lib:list', async (dir: string) => {
  if (!privacy.isVisible(dir)) return { dir, parent: path.dirname(dir) === dir ? null : path.dirname(dir), entries: [], hiddenFiles: 0, error: 'This folder is hidden. Unlock hidden items to see it.' };
  const l = await library.list(dir);
  return { ...l, entries: privacy.entries(l.entries) };
});
handle('lib:hasMedia', (dirs: string[]) => library.hasMedia(dirs));
handle('lib:thumbs', (files: { path: string; size: number; mtime: number }[]) => library.thumbs(files));
handle('lib:pauseThumbs', (p: boolean) => library.pauseThumbs(p));
handle('lib:preview', async (p: string) => {
  const r = attic.remoteFor(p);
  return library.preview(p, r ? await r.stat().then(s => ({ size: s.size, mtime: s.mtimeMs })) : undefined);
});
handle('lib:search', (root: string, q: string) => library.search(root, q, u => send('lib:search', { ...u, items: privacy.entries(u.items) }),
  (r, text) => (watch.indexedFor(r) ? watch.searchIndex(r, text, SEARCH_LIMIT) : null)));
handle('lib:cancelSearch', (id?: number) => library.cancelSearch(id));
// v1.0.4: the details card (one file at a time; hidden items stay hidden).
handle('lib:details', (p: string) => {
  if (!privacy.isVisible(p)) throw new Error('This item is hidden. Unlock hidden items to see it.');
  return fileDetails(p, {
    exiftool: fs.existsSync(tags.exiftool()) ? tags.exiftool() : null,
    remote: f => attic.remoteFor(f),
    people: f => tags.peopleIn(f),
    imageSize: async f => {
      const m = await (await import('sharp')).default(f).metadata();
      return m.width && m.height ? { width: m.width, height: m.height, format: m.format } : null;
    },
  });
});
handle('lib:cacheSize', () => library.cacheSize());

// ---- 1.0.8 people in a video ----
handle('videoFaces:get', (p: string, size: number, mtime: number) => videoFaces.get(p, size, mtime));
handle('videoFaces:start', (p: string, size: number, mtime: number) => videoFaces.start(p, size, mtime));
handle('videoFaces:cancel', () => videoFaces.cancel());
handle('videoFaces:related', (p: string) => videoFaces.related(p));   // 1.0.13: More like this
// 1.1.0 Duplicate videos (Tidy up)
handle('vdupes:status', () => videoDupes.status());
handle('vdupes:scan', () => { videoDupes.scan(s => send('vdupes:state', s)); return videoDupes.status(); });
handle('vdupes:cancel', () => videoDupes.cancel());
handle('vdupes:not', (file: string, others: string[]) => videoDupes.notDuplicate(file, others));
handle('vdupes:clearNot', () => videoDupes.clearNotDuplicates());
handle('vdupes:apply', (c: import('@shared/types').DupeChoices) => videoDupes.apply(c, p => send('vdupes:apply', p)).then(r => { stats.add('dupesRemoved', r.moved.length); return r; }));

// ---- 1.0.7 Attic ----
handle('attic:status', () => attic.status());
handle('attic:current', () => attic.current());
handle('attic:find', () => attic.find());
handle('attic:connect', (address: string, port?: number) => attic.connect(address, port));
handle('attic:pair', (code: string) => attic.pair(code));
handle('attic:signIn', (username: string, password: string, master: boolean) => attic.signIn(username, password, master));
handle('attic:signOut', () => attic.signOut());
handle('attic:forget', () => attic.forget());
handle('attic:shares', () => attic.shares());
handle('attic:list', (p: string) => attic.list(p));
handle('attic:videos', (fresh?: boolean) => attic.videos(!!fresh));
handle('attic:newFolder', (parent: string, name: string) => attic.newFolder(parent, name));
handle('attic:move', (p: string, toFolder: string, name?: string) => attic.move(p, toFolder, name));
handle('attic:trash', (paths: string[]) => attic.trash(paths));
handle('attic:toAttic', (paths: string[], dest: string, move: boolean) => attic.toAttic(paths, dest, move));
handle('attic:fromAttic', (items: { path: string; kind: string; size: number }[], dest: string, move: boolean) => attic.fromAttic(items, dest, move));
handle('lib:clearCache', () => library.clearCache());

// ---- video player (v2.0 Phase B) ----
handle('player:open', (p: string, caps: PlayerCaps) => player.open(p, caps));
handle('player:seek', (id: string, t: number, opts?: { audio?: number; fallback?: boolean }) => player.seek(id, t, opts));
handle('player:close', (id: string) => { player.close(id); watch.pause('player', false); });
handle('player:subtitles', (id: string, track: string) => player.subtitles(id, track));
handle('player:loadSubtitle', async (id: string) => {
  const r = await dialog.showOpenDialog(win!, { title: 'Choose a subtitle file', properties: ['openFile'], filters: [{ name: 'Subtitles', extensions: ['srt', 'ass', 'ssa', 'vtt'] }] });
  if (r.canceled) return null;
  const tracks = player.addSubtitleFile(id, r.filePaths[0]);
  return { tracks, id: player.subtitleTrackId(id, r.filePaths[0]) };
});
handle('player:frame', (p: string, t: number) => player.frame(p, t));
handle('player:position', (p: string, t: number, d: number) => { player.savePosition(p, t, d); send('player:positions', { [p]: tags.tagStore().positions([p])[p] ?? null }); });
handle('player:positions', (paths: string[]) => tags.tagStore().positions(paths));   // 1.0.8: the line under video thumbnails
// 1.2.0 Home dashboard: time, what was done, the library and the most used labels (hidden ones left out).
handle('stats:dashboard', () => {
  const s = stats.summary();
  const t = watch.totals();
  const of = (k: string) => t.find(x => x.kind === k) ?? { n: 0, bytes: 0 };
  let people = 0;
  try { people = (sort.getDb().prepare('SELECT COUNT(*) AS n FROM people').get() as { n: number }).n; } catch { /* no faces yet */ }
  const labels = tags.labels().filter(l => !l.hidden && l.count > 0).sort((a, b) => b.count - a.count).slice(0, 8).map(l => ({ name: l.name, count: l.count, color: l.color }));
  return { ...s, library: { photos: of('image').n, videos: of('video').n, bytes: of('image').bytes + of('video').bytes, people, watched: tags.tagStore().watchedPaths().length, drives: watch.status().length }, labels,
    recent: privacy.entries(watch.newest(80)).filter(e => !e.hidden).slice(0, 24) };
});
// 1.2.2 (PIX-2): the Home slideshow's photos: random, or narrowed to a label, starred photos or a folder; hidden ones never.
handle('home:slides', async (o: SlideFilter) => {
  const under = o.folder ? o.folder.replace(/[\\/]+$/, '').toLowerCase() : null;
  const inFolder = (p: string) => !under || p.toLowerCase().startsWith(under + path.sep) || p.toLowerCase().startsWith(under + '/');
  let list: MediaEntry[];
  if (o.label || o.minStars) {
    if (o.label && !privacy.filterAllowed([o.label])) return [];
    list = (await tags.query({ labels: o.label ? [o.label] : [], mode: 'all', minStars: o.minStars ?? 0 }, '')).filter(m => m.kind === 'image' && !m.offline && inFolder(m.path));
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  } else list = watch.randomImages(300, o.folder);
  return privacy.entries(list).filter(e => !e.hidden).slice(0, 80).map(({ path: p, name, kind, size, mtime }) => ({ path: p, name, kind, size, mtime }));
});
handle('home:slide', async (p: string) => {
  if (!privacy.isVisible(p)) throw new Error('This item is hidden. Unlock hidden items to see it.');
  return library.screenCopy(p);
});   // 1.2.4 (PIX-12)
// 1.2.2 (PIX-5): People Portfolio, read from its backups.
portfolio.setLog(t => log('info', t));
// 1.2.8 (PIX-25): videos per person, for People Portfolio's side panel. Counted a moment after labels change and when the
// user turns to another window (People Portfolio is one); the file is only written when a count changed.
let countTimer: NodeJS.Timeout | null = null, countedAt = 0;
function countVideosNow(): void {
  if (countTimer) { clearTimeout(countTimer); countTimer = null; }
  countedAt = Date.now();
  try {
    const n = portfolioVideos.writeCounts(getSettings().portfolio.dir, () => tags.tagStore().labelledFiles(), privacy.hiddenTest);
    if (n !== null) log('info', `People Portfolio: video counts written for ${n} people`);
  } catch (e) { log('warn', 'Video counts for People Portfolio could not be written', e); }
}
const countVideosSoon = () => { if (countTimer) clearTimeout(countTimer); countTimer = setTimeout(countVideosNow, 2500); };
const COUNT_AFTER = /^(tags:(addLabel|removeLabel|renameLabel|deleteLabel|import|restore|setLocation|findMoved)|privacy:(hide|hideLabel|removePassword)|portfolio:setDir)$/;
/** Its settings, with sorted folders sent from here (1.2.7) matched to the photo folders they became. */
const portfolioSettings = () => {
  const s = getSettings().portfolio, found = portfolio.matchSent(s);
  if (found) updateSettings({ portfolio: { ...s, folders: { ...s.folders, ...found } } });
  return getSettings().portfolio;
};
const portfolioStatus = () => portfolio.folders(portfolioSettings(), n => watch.dirsNamed(n));
handle('portfolio:status', async () => portfolioStatus());
handle('portfolio:setDir', async (dir: string | null) => { updateSettings({ portfolio: { ...getSettings().portfolio, dir } }); return portfolioStatus(); });
handle('portfolio:setFolder', async (id: string, p: string | null) => {
  const folders = { ...getSettings().portfolio.folders };
  if (p) folders[id] = p; else delete folders[id];
  updateSettings({ portfolio: { ...getSettings().portfolio, folders } });
  return portfolioStatus();
});
// 1.2.7 (PIX-23): named person folders → People Portfolio (a list in its backup folder; it is added there)
handle('portfolio:sendPlan', async (root: string) => {
  const dir = getSettings().portfolio.dir, all = sort.namedFolders(root);
  const named = privacy.paths(all.named, x => x.dir);
  if (!dir || !fs.existsSync(dir)) return { ready: false, reason: dir ? 'People Portfolio’s backup folder can’t be reached. Is its drive connected?' : 'Choose the folder People Portfolio backs up to first, in Settings → People Portfolio.', people: [], unnamed: all.unnamed, waiting: 0 };
  return { ready: true, people: portfolioSend.states(dir, named.map(({ cover: _c, ...x }) => x)), unnamed: all.unnamed, waiting: portfolioSend.waiting(dir) };
});
handle('portfolio:send', async (root: string, ids: number[]) => {
  const dir = getSettings().portfolio.dir;
  if (!dir) throw new Error('Choose the folder People Portfolio backs up to first.');
  const pick = new Set(ids);
  const n = portfolioSend.send(dir, root, privacy.paths(sort.namedFolders(root).named, x => x.dir).filter(p => pick.has(p.id)));
  const s = getSettings().portfolio;
  updateSettings({ portfolio: { ...s, sent: [root, ...(s.sent ?? []).filter(r => r.toLowerCase() !== root.toLowerCase())].slice(0, 20) } });
  log('info', `People Portfolio: ${n} person folder(s) sent`);
  return n;
});
handle('portfolio:match', async (labels: string[]) => portfolio.match(portfolioSettings(), labels));
handle('app:pipAgain', () => { if (win?.isMinimized() && getSettings().pipOnMinimize) win.webContents.executeJavaScript('window.__pixhavenPip?.(true)', true).catch(() => {}); });
handle('app:restore', () => { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); });   // 1.2.1: back from the small window
handle('player:watchedPaths', () => tags.tagStore().watchedPaths());                        // 1.1.4: Watched filter
handle('player:setWatched', (p: string, on: boolean, d: number) => { tags.tagStore().setWatched(p, on, d); send('player:positions', { [p]: tags.tagStore().positions([p])[p] ?? null }); });
handle('player:playing', (b: boolean) => { player.playing(b); watch.pause('player', b); });
handle('player:recent', async () => privacy.paths(await player.recent(), r => r.path));
handle('player:clearRecent', (paths?: string[]) => player.clearRecent(paths));   // 1.0.9
// 1.2.3 (PIX-8): why a video will not play, and a repaired copy
handle('player:diagnose', (p: string, ctx: { error?: string; reached?: number; duration?: number }, id?: string) => playDoctor.diagnose(p, { ...ctx, streamError: id ? player.streamError(id) : '' }));
handle('player:repair', (p: string) => playDoctor.repair(p));

// ---- labels and stars (v2.0 Phase C) ----
type Ref = { path: string; size: number; mtime: number };
const seen = <T extends { tags: Record<string, MediaTags>; labels: LabelInfo[] }>(r: T): T => ({ ...r, tags: privacy.tags(r.tags), labels: privacy.labels(r.labels) });
handle('tags:labels', () => privacy.labels(tags.labels()));
handle('tags:forFiles', async (files: Ref[]) => { const r = await tags.forFiles(files); return { ...r, tags: privacy.tags(r.tags) }; });
handle('tags:setStars', async (files: Ref[], stars: number) => seen(await tags.setStars(files, stars)));
handle('tags:classify', () => tags.classifyLabels());   // 1.0.6: who made the old labels, now
handle('tags:addLabel', async (files: Ref[], name: string, color: string | null) => seen(await tags.addLabel(files, name, color)));
handle('tags:removeLabel', async (paths: string[], id: number) => seen(await tags.removeLabel(paths, id)));
handle('tags:renameLabel', (id: number, name: string) => { const r = tags.renameLabel(id, name); return { ...r, labels: privacy.labels(r.labels) }; });
handle('tags:setColor', (id: number, color: string | null) => privacy.labels(tags.setColor(id, color)));
handle('tags:deleteLabel', (id: number) => privacy.labels(tags.deleteLabel(id)));
handle('tags:query', async (filter: TagFilter, text: string) => {
  if (!privacy.filterAllowed(filter.labels)) return [];
  const hid = privacy.isUnlocked() ? new Set<number>() : new Set(tags.tagStore().hiddenLabelIds());
  return privacy.entries(await tags.query(filter, text)).map(m => (hid.size ? { ...m, labels: m.labels.filter(l => !hid.has(l)) } : m));
});
// v2.11 Video editor: converting
handle('conv:caps', () => convert.capabilities());
handle('conv:inspect', (paths: string[]) => convert.inspect(paths));
handle('conv:start', (files: string[], o: ConvertOptions) => {
  const { jobId, done } = convert.start(files, o, p => send('conv:progress', p));
  done.then(r => {
    send('conv:done', { jobId, ...r });
    stats.add('converted', r.done.length);
    if (r.done.length) notifyDone('PixHaven: converted', `${r.done.length} file${r.done.length === 1 ? '' : 's'} ready${r.failed.length ? `, ${r.failed.length} failed` : ''}.`);
  }).catch(e => send('conv:done', { jobId, done: [], failed: files.map(f => ({ path: f, reason: friendlyError(e) })), skipped: [], cancelled: false }));
  return jobId;
});
handle('conv:cancel', () => convert.cancel());
// v2.11 phase 2: edit, join, frames
const convDone = (jobId: string, done: Promise<ConvertResult>, what: string) => {
  done.then(r => {
    send('conv:done', { jobId, ...r });
    stats.add('converted', r.done.length);
    if (r.done.length) notifyDone(`PixHaven: ${what}`, `${r.done.length} file${r.done.length === 1 ? '' : 's'} ready.`);
  }).catch(e => send('conv:done', { jobId, done: [], failed: [{ path: what, reason: friendlyError(e) }], skipped: [], cancelled: false }));
  return jobId;
};
handle('conv:edit', (file: string, spec: EditSpec) => { const { jobId, done } = convert.startEdit(file, spec, p => send('conv:progress', p)); return convDone(jobId, done, 'video edited'); });
handle('conv:join', (files: string[], o: Pick<EditSpec, 'output' | 'outDir'>) => { const { jobId, done } = convert.startJoin(files, o, p => send('conv:progress', p)); return convDone(jobId, done, 'videos joined'); });
handle('conv:frames', (file: string, at: number | null, every: number | null, format: 'jpg' | 'png') => convert.saveFrames(file, at, every, format));
handle('conv:pickMusic', async () => {
  const r = await dialog.showOpenDialog(win!, { title: 'Choose music', properties: ['openFile'], filters: [{ name: 'Sound', extensions: ['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'opus', 'wma'] }] });
  return r.canceled ? null : r.filePaths[0];
});
handle('conv:pickFiles', async () => {
  const r = await dialog.showOpenDialog(win!, { title: 'Choose videos or photos to convert', properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Videos, sound and photos', extensions: ['mp4', 'mov', 'm4v', 'mkv', 'avi', 'wmv', 'webm', 'mts', 'm2ts', 'ts', '3gp', 'flv', 'mpg', 'mpeg', 'hevc', 'mp3', 'm4a', 'wav', 'flac', 'heic', 'heif', 'avif', 'jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff'] }, { name: 'All files', extensions: ['*'] }] });
  return r.canceled ? [] : r.filePaths;
});
// v2.10 Wallpaper recommended
handle('wall:screens', () => wallpaper.screens());
handle('wall:scan', (source: string, screenId: number | null) => wallpaper.scan(source, screenId, p => send('wall:progress', p)));
handle('wall:cancel', () => wallpaper.cancel());
handle('wall:set', async (p: string) => { const r = await wallpaper.setWallpaper(p); stats.add('wallpapers'); return r; });
handle('wall:chooseFolder', async () => {
  const r = await dialog.showOpenDialog(win!, { title: 'Look for wallpapers in…', properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
// v2.10 hidden items
handle('privacy:status', () => privacy.status());
handle('privacy:setPassword', (current: string | null, next: string) => privacy.setPassword(current, next));
handle('privacy:removePassword', (current: string) => privacy.removePassword(current));
handle('privacy:unlock', (password: string) => privacy.unlock(password));
handle('privacy:lock', () => privacy.lock());
handle('privacy:hide', (items: { path: string; folder: boolean }[], on: boolean) => privacy.hide(items, on));
handle('privacy:hideLabel', (id: number, on: boolean) => privacy.hideLabel(id, on));
handle('tags:renameFile', (p: string, name: string) => tags.renameFile(p, name));
// v2.5 Photos tab
sort.setOnKnown(k => send('photos:known', privacy.paths(k, x => x.path)));   // 1.2.5: hidden folders stay hidden here too
handle('photos:folders', async () => privacy.paths(await sort.knownFolders(), k => k.path));
handle('photos:person', (pid: number) => { const r = sort.personItems(pid); return r.dir && !privacy.isVisible(r.dir) ? { dir: null, items: [] } : { ...r, items: privacy.entries(r.items) }; });
// v2.9 merge a person into the people they really are
handle('photos:mergeSuggest', (pid: number) => sort.mergeSuggest(pid));
handle('photos:merge', async (pid: number, moves: { imageId: number; to: number }[] | null, all: number | null) => {
  const { moves: moved, files, ...r } = await sort.mergePerson(pid, moves, all);
  await tags.afterSort(moved, files).catch(e => log('warn', 'Updating labels after merging failed', e));
  return { merged: r.merged, moved: r.moved, renamed: r.renamed, left: r.left, removed: r.removed, skipped: r.skipped };
});
// 1.2.7 (PIX-24) check for mix-ups; hidden people are left out while locked
const mixProgress = (done: number, total: number) => send('photos:mix-progress', { done, total });
handle('photos:mixups', async (fid: number, only: number | null = null) => {   // only: one person's folder (1.2.8, PIX-26)
  const r = await sort.mixups(fid, mixProgress, only);
  const seen = (id: number | null) => { const d = id === null ? null : sort.personDirOf(id); return !d || privacy.isVisible(d); };
  return { ...r, findings: r.findings.filter(f => seen(f.personId) && seen(f.toId)) };
});
handle('photos:mixDismiss', (key: string) => sort.mixDismiss(key));
handle('photos:mixMove', async (fid: number, picks: MixPick[] | null) => {
  const { moves: moved, files, ...r } = await sort.mixMove(fid, picks, mixProgress);
  await tags.afterSort(moved, files).catch(e => log('warn', 'Updating labels after separating people failed', e));
  return { moved: r.moved, people: r.people, skipped: r.skipped };
});
// v2.8 combine people across sorted folders
handle('photos:match', (fids: number[]) => sort.matchAcross(fids, { combine: p => send('photos:combine-progress', p) }));
handle('photos:combineEstimate', (req: CombineRequest) => sort.combineEstimate(req));
handle('photos:combine', async (req: CombineRequest) => {
  const { moves, files, roots: _roots, ...r } = await sort.combine(req, { combine: p => send('photos:combine-progress', p) });
  // Labels and stars follow the moved photos; the ones whose names inside changed are read again.
  await tags.afterSort(moves, files).catch(e => log('warn', 'Updating labels after combining failed', e));
  notifyDone('PixHaven: people combined', `${r.people} people in ${path.basename(r.dest)}, ${r.moved} files moved.`);
  return r;
});
handle('files:paste', (paths: string[], dest: string, mode: 'copy' | 'move') => tags.pasteItems(paths, dest, mode));
handle('files:pasteTo', async (paths: string[], mode: 'copy' | 'move') => {
  const what = `${paths.length} item${paths.length > 1 ? 's' : ''}`;
  const r = await dialog.showOpenDialog(win!, { title: `${mode === 'copy' ? 'Copy' : 'Move'} ${what} to…`, properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : tags.pasteItems(paths, r.filePaths[0], mode);
});
handle('files:newFolder', (parent: string, name: string) => tags.newFolder(parent, name));
handle('files:rename', (p: string, name: string) => library.withoutThumbsIn(p, () => tags.renameItem(p, name)));
handle('tags:moveFiles', async (paths: string[]) => {
  const r = await dialog.showOpenDialog(win!, { title: `Move ${paths.length} file${paths.length > 1 ? 's' : ''} to…`, properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : tags.moveFiles(paths, r.filePaths[0]);
});
handle('tags:export', async (format: 'json' | 'csv') => {
  const r = await dialog.showSaveDialog(win!, {
    title: 'Export labels and stars', defaultPath: path.join(app.getPath('documents'), `PixHaven labels ${new Date().toISOString().slice(0, 10)}.${format}`),
    filters: [format === 'csv' ? { name: 'CSV (Excel)', extensions: ['csv'] } : { name: 'PixHaven labels (JSON)', extensions: ['json'] }],
  });
  return r.canceled || !r.filePath ? null : { file: r.filePath, count: tags.exportTo(r.filePath) };
});
handle('tags:import', async () => {
  const r = await dialog.showOpenDialog(win!, { title: 'Import labels and stars', properties: ['openFile'], filters: [{ name: 'PixHaven labels', extensions: ['json', 'csv'] }] });
  return r.canceled ? null : tags.importFrom(r.filePaths[0]);
});
handle('tags:findMoved', async () => {
  const r = await dialog.showOpenDialog(win!, { title: 'Look for moved photos and videos in…', properties: ['openDirectory'] });
  return r.canceled ? null : tags.findMoved(r.filePaths[0]);
});
handle('tags:missing', () => tags.missingCount());
handle('tags:backups', () => tags.backups());
handle('tags:backupNow', () => tags.backupNow());
handle('tags:restore', (file: string) => tags.restore(file));
handle('tags:location', () => ({ path: tags.dbPath(), isDefault: tags.dbPath() === tags.defaultDbPath() }));
handle('tags:chooseLocation', async () => {
  const r = await dialog.showOpenDialog(win!, { title: 'Keep the labels database in…', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : { dir: r.filePaths[0], taken: tags.locationTaken(r.filePaths[0]) };
});
handle('tags:setLocation', (dir: string, mode: 'move' | 'use') => tags.setLocation(dir, mode));
handle('tags:playlists', () => privacy.playlists(tags.playlists()));
handle('tags:savePlaylist', (name: string, filter: TagFilter, id?: number) => privacy.playlists(tags.savePlaylist(name, filter, id)));
handle('tags:deletePlaylist', (id: number) => privacy.playlists(tags.deletePlaylist(id)));
handle('tags:writeStatus', () => tags.writeStatus());
handle('tags:setWriteToFiles', (on: boolean) => tags.setWriteToFiles(on));
handle('tags:peopleIn', (p: string) => tags.peopleIn(p));

// ---- watched folders (v2.1) ----
handle('watch:list', () => watch.status());
handle('watch:choose', async () => {
  const r = await dialog.showOpenDialog(win!, { title: 'Watch a folder', properties: ['openDirectory'] });
  return r.canceled ? null : watch.add(r.filePaths[0]);
});
handle('watch:add', (dir: string) => watch.add(dir));
handle('watch:remove', (dir: string) => watch.remove(dir));
handle('watch:reindex', (dir: string) => watch.reindex(dir));
handle('watch:query', (q: WatchQuery) => {
  if (!privacy.filterAllowed(q.filter.labels)) return { items: [], total: 0, truncated: false, tags: {} };
  const r = watch.query(q);
  const items = privacy.entries(r.items);
  return { ...r, items, total: r.total - (r.items.length - items.length), tags: privacy.tags(r.tags) };
});

// Test hooks (dev only): export/import without the file dialogs.
if (!app.isPackaged) {
  handle('tags:testExport', (file: string) => tags.exportTo(file));
  handle('tags:testImport', (file: string) => tags.importFrom(file));
}

handle('shell:showItem', (p: string) => shell.showItemInFolder(p));
handle('shell:openPath', (p: string) => shell.openPath(p));
handle('shell:copyText', (t: string) => clipboard.writeText(String(t)));
handle('logs:open', () => { fs.mkdirSync(logDir(), { recursive: true }); return shell.openPath(logDir()); });
handle('licences:get', () => {
  const dir = path.join(resourcesDir(), 'licences');
  try {
    return fs.readdirSync(dir).filter(f => f.endsWith('.txt')).map(f => ({ name: f.replace(/\.txt$/, ''), text: fs.readFileSync(path.join(dir, f), 'utf8') }));
  } catch { return []; }
});
