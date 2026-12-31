// Typed access to the preload bridge (window.clearup).
import type { DupeApplyProgress, DupeApplyResult, DupeChoices, DupeScanState,
  ApplyProgress, ApplyResult, FolderStatus, GpuStatus, ImageInfo, JobItem, JobUpdate, ModelDownload, ModelId, PhotoRef,
  PowerStatus, QueueItem, ReviewData, SaveResult, ScanProgress, Settings, SortHistory, SortPlan, TidyResults, UpdateStatus, UpscaleOptions,
  FileWriteStatus, Playlist, WatchChange, WatchedFolder, WatchQuery, WatchResult,
  FileOpResult, KnownFolder, LearnPreview, LearnResult, MediaEntry, CombineEstimate, CombineMatch, CombineProgress, CombineRequest, CombineResult, ScanEstimate, MergePlan, MergeResult, PrivacyStatus, WallProgress, WallResult, WallScreen, ConvertCaps, ConvertFile, ConvertOptions, ConvertProgress, ConvertResult, EditSpec,
  AtticListing, AtticShareInfo, VideoFaces, AtticStatus, AtticTransfer, DriveInfo, FileDetails, FolderListing, MediaInfo, SearchUpdate, BackupInfo, ImportResult, LabelInfo, MediaTags, TaggedMedia, TagFilter, PlayerCaps, PlayInfo, PlayProblem, PlayStream, RecentVideo, SubtitleCue, SubtitleTrack,
  Dashboard,
} from '@shared/types';

export interface AppInfo { version: string; gpu: GpuStatus; dedicated: boolean; settings: Settings; onBattery: boolean; pendingSort: string | null }
type Off = () => void;
interface SortApi {
  status(root: string): Promise<FolderStatus>;
  scan(root: string): Promise<string>;
  pause(paused: boolean): Promise<void>;
  cancel(): Promise<void>;
  regroup(fid: number): Promise<void>;
  review(fid: number): Promise<ReviewData>;
  person(pid: number): Promise<PhotoRef[]>;
  merge(from: number, into: number): Promise<void>;
  removeFace(faceId: number): Promise<void>;
  split(pid: number, faceIds: number[]): Promise<number>;
  plan(fid: number): Promise<SortPlan>;
  apply(fid: number): Promise<ApplyResult>;
  finish(sortId: number): Promise<ApplyResult>;
  undo(sortId: number): Promise<{ restored: number; kept: { path: string; reason: string }[] }>;
  personFiles(pid: number): Promise<{ path: string; width: number; height: number }[]>;
  dataSize(): Promise<number>;
  deleteData(): Promise<void>;
  upscaleLow(files: { path: string; width: number; height: number }[]): Promise<string[]>;
  estimate(root: string): Promise<ScanEstimate>;
  learnPreview(root: string): Promise<LearnPreview>;                 // 1.2.5
  learn(root: string, dirs: string[]): Promise<string>;
}
export interface FolderScan { files: { path: string; width: number; height: number }[]; skipped: number; unreadable: string[] }
export type PathKind = 'folder' | 'image' | 'other' | 'missing';

interface TidyApi {
  status(root: string): Promise<{ folderId: number | null; scanned: number; history: SortHistory[] }>;
  scan(root: string): Promise<string>;
  results(fid: number): Promise<TidyResults>;
  organizePlan(fid: number): Promise<SortPlan>;
  setAsidePlan(fid: number, kind: 'duplicates' | 'blurry', ids: number[]): Promise<SortPlan>;
  apply(fid: number): Promise<ApplyResult>;
  undo(sortId: number): Promise<{ restored: number; kept: { path: string; reason: string }[] }>;
  trash(fid: number, ids: number[]): Promise<{ trashed: number; failed: { path: string; reason: string }[] }>;
}

interface LibApi {
  drives(): Promise<DriveInfo[]>;
  list(dir: string): Promise<FolderListing>;
  hasMedia(dirs: string[]): Promise<Record<string, boolean | null>>;
  thumbs(files: { path: string; size: number; mtime: number }[]): Promise<MediaInfo[]>;
  pauseThumbs(p: boolean): Promise<void>;
  preview(p: string): Promise<{ url: string; width: number; height: number; converted: boolean }>;
  search(root: string, q: string): Promise<number>;
  cancelSearch(id?: number): Promise<void>;
  details(p: string): Promise<FileDetails>;
  cacheSize(): Promise<number>;
  clearCache(): Promise<void>;
}

interface VideoFacesApi {
  get(p: string, size: number, mtime: number): Promise<VideoFaces>;
  start(p: string, size: number, mtime: number): Promise<VideoFaces>;
  cancel(): Promise<void>;
  related(p: string): Promise<{ people: { id: number; name: string }[]; videos: { path: string; people: string[] }[] }>;   // 1.0.13
}

interface AtticApi {
  status(): Promise<AtticStatus>;
  current(): Promise<AtticStatus>;
  find(): Promise<{ name: string; address: string; port: number; serverId: string }[]>;
  connect(address: string, port?: number): Promise<AtticStatus>;
  pair(code: string): Promise<AtticStatus>;
  signIn(username: string, password: string, master: boolean): Promise<AtticStatus>;
  signOut(): Promise<AtticStatus>;
  forget(): Promise<AtticStatus>;
  shares(): Promise<AtticShareInfo[]>;
  list(p: string): Promise<AtticListing>;
  videos(fresh?: boolean): Promise<MediaEntry[]>;
  newFolder(parent: string, name: string): Promise<string>;
  move(p: string, toFolder: string, name?: string): Promise<string>;
  trash(paths: string[]): Promise<{ done: string[]; failed: { path: string; reason: string }[] }>;
  toAttic(paths: string[], dest: string, move: boolean): Promise<string>;
  fromAttic(items: { path: string; kind: string; size: number }[], dest: string, move: boolean): Promise<string>;
}

interface PlayerApi {
  open(p: string, caps: PlayerCaps): Promise<PlayInfo>;
  seek(id: string, t: number, opts?: { audio?: number; fallback?: boolean }): Promise<PlayStream>;
  close(id: string): Promise<void>;
  subtitles(id: string, track: string): Promise<SubtitleCue[]>;
  loadSubtitle(id: string): Promise<{ tracks: SubtitleTrack[]; id: string } | null>;
  frame(p: string, t: number): Promise<string>;
  position(p: string, t: number, d: number): Promise<void>;
  positions(paths: string[]): Promise<Record<string, { position: number; duration: number; watched?: boolean }>>;
  watchedPaths(): Promise<string[]>;                                  // 1.1.4
  setWatched(p: string, on: boolean, duration: number): Promise<void>;
  playing(b: boolean): Promise<void>;
  recent(): Promise<RecentVideo[]>;
  clearRecent(paths?: string[]): Promise<void>;
  diagnose(p: string, ctx: { error?: string; reached?: number; duration?: number }, session?: string): Promise<PlayProblem>;   // 1.2.3 PIX-8
  repair(p: string): Promise<{ path: string; how: "copied" | "converted" }>;
}

type Ref = { path: string; size: number; mtime: number };
export type TagUpdate = { tags: Record<string, MediaTags>; labels: LabelInfo[] };
interface TagsApi {
  labels(): Promise<LabelInfo[]>;
  forFiles(files: Ref[]): Promise<{ tags: Record<string, MediaTags>; relinked: string[] }>;
  setStars(files: Ref[], stars: number): Promise<TagUpdate>;
  classify(): Promise<number>;
  addLabel(files: Ref[], name: string, color: string | null): Promise<TagUpdate>;
  removeLabel(paths: string[], id: number): Promise<TagUpdate>;
  renameLabel(id: number, name: string): Promise<{ mergedInto: number | null; labels: LabelInfo[] }>;
  setColor(id: number, color: string | null): Promise<LabelInfo[]>;
  deleteLabel(id: number): Promise<LabelInfo[]>;
  query(filter: TagFilter, text: string): Promise<TaggedMedia[]>;
  renameFile(p: string, name: string): Promise<string>;
  moveFiles(paths: string[]): Promise<{ moved: { from: string; to: string }[]; failed: { path: string; reason: string }[] } | null>;
  exportTo(format: 'json' | 'csv'): Promise<{ file: string; count: number } | null>;
  importFrom(): Promise<ImportResult | null>;
  findMoved(): Promise<number | null>;
  missing(): Promise<number>;
  backups(): Promise<BackupInfo[]>;
  backupNow(): Promise<BackupInfo>;
  restore(file: string): Promise<void>;
  location(): Promise<{ path: string; isDefault: boolean }>;
  chooseLocation(): Promise<{ dir: string; taken: boolean } | null>;
  setLocation(dir: string, mode: 'move' | 'use'): Promise<string>;
  playlists(): Promise<Playlist[]>;
  savePlaylist(name: string, filter: TagFilter, id?: number): Promise<Playlist[]>;
  deletePlaylist(id: number): Promise<Playlist[]>;
  writeStatus(): Promise<FileWriteStatus>;
  setWriteToFiles(on: boolean): Promise<number>;
  peopleIn(path: string): Promise<string[]>;
}
interface WatchApi {
  list(): Promise<WatchedFolder[]>;
  choose(): Promise<WatchedFolder[] | null>;
  add(dir: string): Promise<WatchedFolder[]>;
  remove(dir: string): Promise<WatchedFolder[]>;
  reindex(dir: string): Promise<WatchedFolder[]>;
  query(q: WatchQuery): Promise<WatchResult>;
  pauseUser(on: boolean): Promise<void>;    // 1.1.2
  pausedBy(): Promise<string[]>;
}

interface PhotosApi {
  folders(): Promise<KnownFolder[]>;
  person(pid: number): Promise<{ dir: string | null; items: MediaEntry[] }>;
  match(folderIds: number[]): Promise<CombineMatch>;
  combineEstimate(req: CombineRequest): Promise<CombineEstimate>;
  combine(req: CombineRequest): Promise<CombineResult>;
  mixups(fid: number, only?: number | null): Promise<import('@shared/types').MixCheck>;        // 1.2.7 PIX-24; only: one person (1.2.8 PIX-26)
  mixDismiss(key: string): Promise<void>;
  mixMove(fid: number, picks: import('@shared/types').MixPick[] | null): Promise<import('@shared/types').MixApplyResult>;
  mergeSuggest(pid: number): Promise<MergePlan>;
  merge(pid: number, moves: { imageId: number; to: number }[] | null, all: number | null): Promise<MergeResult>;
}
interface FilesApi {
  paste(paths: string[], dest: string, mode: 'copy' | 'move'): Promise<FileOpResult>;
  pasteTo(paths: string[], mode: 'copy' | 'move'): Promise<FileOpResult | null>;
  newFolder(parent: string, name: string): Promise<string>;
  rename(p: string, name: string): Promise<string>;
}

interface Api {
  photos: PhotosApi;
  files: FilesApi;
  lib: LibApi;
  tags: TagsApi;
  player: PlayerApi;
  attic: AtticApi;
  videoFaces: VideoFacesApi;
  vdupes: {   // 1.1.0 Duplicate videos
    status(): Promise<DupeScanState>;
    scan(): Promise<DupeScanState>;
    cancel(): Promise<void>;
    apply(c: DupeChoices): Promise<DupeApplyResult>;
    notDuplicate(file: string, others: string[]): Promise<DupeScanState>;   // 1.2.5
    clearNotDuplicates(): Promise<DupeScanState>;
  };
  onLibThumb(cb: (i: MediaInfo) => void): Off;
  onAtticStatus(cb: (s: AtticStatus) => void): Off;
  onVideoFaces(cb: (v: VideoFaces) => void): Off;
  onDupesState(cb: (s: DupeScanState) => void): Off;
  onDupesApply(cb: (p: DupeApplyProgress) => void): Off;
  onPositions(cb: (p: Record<string, { position: number; duration: number; watched?: boolean } | null>) => void): Off;
  onAtticTransfer(cb: (t: AtticTransfer) => void): Off;
  onLibSearch(cb: (u: SearchUpdate) => void): Off;
  watch: WatchApi;
  onWatchStatus(cb: (s: WatchedFolder[]) => void): Off;
  onWatchChanged(cb: (c: WatchChange) => void): Off;
  onWriteStatus(cb: (s: FileWriteStatus) => void): Off;
  onTagsFromFiles(cb: (paths: string[]) => void): Off;
  tidy: TidyApi;
  onTidyProgress(cb: (p: ScanProgress) => void): Off;
  onTidyScanned(cb: (r: { folderId: number; cancelled?: boolean }) => void): Off;
  onTidyApply(cb: (p: ApplyProgress) => void): Off;
  appInfo(): Promise<AppInfo>;
  takePendingSort(): Promise<string | null>;
  power(): Promise<PowerStatus>;
  queueList(): Promise<QueueItem[]>;
  queueCancel(id: string): Promise<void>;
  modelsStatus(): Promise<{ installed: Record<ModelId, boolean>; download: ModelDownload; sizeMb: number }>;
  downloadModels(): Promise<ModelDownload>;
  updateStatus(): Promise<UpdateStatus>;
  checkUpdates(): Promise<UpdateStatus>;
  installUpdate(): Promise<void>;
  sort: SortApi;
  onQueue(cb: (q: QueueItem[]) => void): Off;
  onPower(cb: (p: PowerStatus) => void): Off;
  onModels(cb: (d: ModelDownload) => void): Off;
  onUpdate(cb: (u: UpdateStatus) => void): Off;
  onSortProgress(cb: (p: ScanProgress) => void): Off;
  onSortScanned(cb: (r: { folderId: number; cancelled?: boolean; learned?: LearnResult }) => void): Off;
  onMixProgress(cb: (p: { done: number; total: number }) => void): Off;   // 1.2.7
  onKnownFolders(cb: (k: KnownFolder[]) => void): Off;   // 1.2.5: the Photos list, counted again in the background
  onApplyProgress(cb: (p: ApplyProgress) => void): Off;
  onCombineProgress(cb: (p: CombineProgress) => void): Off;
  privacy: {
    status(): Promise<PrivacyStatus>;
    setPassword(current: string | null, next: string): Promise<PrivacyStatus>;
    removePassword(current: string): Promise<PrivacyStatus>;
    unlock(password: string): Promise<PrivacyStatus>;
    lock(): Promise<PrivacyStatus>;
    hide(items: { path: string; folder: boolean }[], on: boolean): Promise<PrivacyStatus>;
    hideLabel(id: number, on: boolean): Promise<PrivacyStatus>;
  };
  onPrivacy(cb: (s: PrivacyStatus) => void): Off;
  wall: {
    screens(): Promise<WallScreen[]>;
    scan(source: string, screenId: number | null): Promise<WallResult>;
    cancel(): Promise<void>;
    set(p: string): Promise<void>;
    chooseFolder(): Promise<string | null>;
  };
  onWallProgress(cb: (p: WallProgress) => void): Off;
  conv: {
    caps(): Promise<ConvertCaps>;
    inspect(paths: string[]): Promise<ConvertFile[]>;
    start(files: string[], o: ConvertOptions): Promise<string>;
    cancel(): Promise<void>;
    pickFiles(): Promise<string[]>;
    edit(file: string, spec: EditSpec): Promise<string>;
    join(files: string[], o: Pick<EditSpec, 'output' | 'outDir'>): Promise<string>;
    frames(file: string, at: number | null, every: number | null, format: 'jpg' | 'png'): Promise<{ files: string[]; dir: string }>;
    pickMusic(): Promise<string | null>;
  };
  onConvProgress(cb: (p: ConvertProgress) => void): Off;
  onConvDone(cb: (r: ConvertResult & { jobId: string }) => void): Off;
  onOpenSort(cb: (folder: string) => void): Off;
  detectGpu(): Promise<{ gpu: GpuStatus; dedicated: boolean }>;
  getSettings(): Promise<Settings>;
  setSettings(patch: Partial<Settings>): Promise<Settings>;
  openImages(): Promise<string[]>;
  dashboard(): Promise<Dashboard>;   // 1.2.0 Home
  openFolder(title?: string): Promise<string | null>;
  pathKind(p: string): Promise<PathKind>;
  inspectImage(p: string): Promise<ImageInfo>;
  imageSize(p: string): Promise<{ width: number; height: number } | null>;
  scanFolder(p: string): Promise<FolderScan>;
  startJob(req: { files: { path: string; width: number; height: number }[]; opts: UpscaleOptions; mode: 'single' | 'folder' | 'replace' }): Promise<string>;
  cancelJob(id: string): Promise<void>;
  saveResult(req: { jobId: string; itemId: string; item: JobItem; saveAs: boolean }): Promise<SaveResult>;
  showItem(p: string): Promise<void>;
  restoreWindow(): Promise<void>;   // 1.2.1
  pipAgain(): Promise<void>;
  slides(f: import('@shared/types').SlideFilter): Promise<import('@shared/types').MediaEntry[]>;   // 1.2.2 PIX-2
  slide(path: string): Promise<string>;   // 1.2.4 PIX-12: the address of a screen-sized copy
  portfolio: {   // 1.2.2 PIX-5
    status(): Promise<import('@shared/types').PortfolioStatus>;
    setDir(dir: string | null): Promise<import('@shared/types').PortfolioStatus>;
    setFolder(id: string, path: string | null): Promise<import('@shared/types').PortfolioStatus>;
    match(labels: string[]): Promise<import('@shared/types').PortfolioPerson[]>;
    sendPlan(root: string): Promise<import('@shared/types').PortfolioSendPlan>;   // 1.2.7 PIX-23
    send(root: string, ids: number[]): Promise<number>;
  };
  openPath(p: string): Promise<string>;
  openMedia(title?: string): Promise<string[]>;
  copyText(t: string): Promise<void>;
  openLogs(): Promise<string>;
  licences(): Promise<{ name: string; text: string }[]>;
  pathForFile(f: File): string;
  onJobUpdate(cb: (u: JobUpdate) => void): () => void;
}

declare global { interface Window { clearup: Api } }
export const api = window.clearup;

/** Strip Electron's "Error invoking remote method 'x': Error: " prefix. */
export const errorText = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export const fmtBytes = (n: number) => n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
export function fmtDuration(s: number): string {
  if (s < 60) return `${Math.max(1, Math.round(s))} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
  return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
}

/** Is this file inside that folder? (Windows "\" or Linux "/" paths) */
export const isIn = (file: string, dir: string) => { const f = file.toLowerCase(), d = dir.toLowerCase(); return f.startsWith(d + '\\') || f.startsWith(d + '/'); };
/** Name of the bin deleted files go to on this system. */
export const binName = navigator.userAgent.includes('Windows') ? 'Recycle Bin' : 'Trash';
/** Video length as 1:05 or 1:02:03. */
export function fmtClock(s: number): string {
  const t = Math.round(s), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
