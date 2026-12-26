// Watched folders (v2.1, LIB-08): a background index of the photos and videos under the folders the user chose, so
// search and filters work without browsing first. index.db is a rebuildable cache (not backed up, not exported).
// A pass walks the folder tree with a queue kept in the database, so a cancelled or interrupted pass resumes where
// it stopped; each pass stamps what it saw with a new generation number, and files left with an older one when the
// pass ends were deleted while PixHaven was not looking. No Electron imports.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { MediaEntry, MediaKind } from '../../shared/types';
import { mediaKind } from '../../shared/types';
import { skipDir as browseSkip } from './browse';
import { REMOVED_DUPLICATES } from '../../shared/types';
/** 1.1.0: what Duplicate videos set aside is not indexed again (it would be found as a duplicate once more). */
const skipDir = (name: string, showSystem: boolean) => browseSkip(name, showSystem) || name.toLowerCase() === REMOVED_DUPLICATES.toLowerCase();
import { dropTsCode, isTsVideo } from './ts-video';

const IS_WIN = process.platform === 'win32';
const CI = IS_WIN ? 'COLLATE NOCASE' : '';
const same = (a: string, b: string) => (IS_WIN ? a.toLowerCase() === b.toLowerCase() : a === b);

export interface FileRef { path: string; size: number; mtime: number }
export interface RootRow { id: number; path: string; gen: number; scanning: number; last_scan: number | null; offline: number; files: number; pending: number }
export type RootInfo = Omit<RootRow, 'files' | 'pending'>;
export interface DirChange { added: FileRef[]; removed: string[] }
export interface ScanControl {
  signal?: AbortSignal;
  showSystem?: boolean;
  /** Resolves when indexing may go on (it waits here while a video plays). */
  gate?: () => Promise<void>;
  onProgress?: (scanned: number) => void;
  onChange?: (dir: string, c: DirChange) => void | Promise<void>;
}

const there = (p: string) => fs.promises.access(p).then(() => true, () => false);

/** Is `p` the folder `dir` or inside it? */
export function isInside(p: string, dir: string): boolean {
  const d = dir.replace(/[\\/]+$/, '');
  if (same(p, d)) return true;
  const pre = d + path.sep;
  return IS_WIN ? p.toLowerCase().startsWith(pre.toLowerCase()) : p.startsWith(pre);
}

/** 1.0.9: is this folder inside a watched folder in a part the walk leaves out (AppData, Program Files, $Recycle.Bin,
 * .git, node_modules…)? Changes there (a browser's cache, Temp, PixHaven's own thumbnails) must not be read at all. */
export function inSkipped(dir: string, root: string, showSystem: boolean): boolean {
  if (!isInside(dir, root)) return true;
  const rel = path.relative(root, dir);
  return !!rel && rel.split(/[\\/]/).some(seg => seg && skipDir(seg, showSystem));
}

export class MediaIndex {
  readonly db: DatabaseSync;

  constructor(readonly file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS roots (
        id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE ${CI}, gen INTEGER NOT NULL DEFAULT 0,
        scanning INTEGER NOT NULL DEFAULT 0, last_scan INTEGER, offline INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS files (
        path TEXT PRIMARY KEY ${CI}, root INTEGER NOT NULL, dir TEXT NOT NULL ${CI}, name TEXT NOT NULL, kind TEXT NOT NULL,
        size INTEGER NOT NULL, mtime INTEGER NOT NULL, gen INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS files_dir ON files(dir);
      CREATE INDEX IF NOT EXISTS files_root ON files(root, gen);
      CREATE INDEX IF NOT EXISTS files_size ON files(size);
      CREATE TABLE IF NOT EXISTS dirs (path TEXT PRIMARY KEY ${CI}, root INTEGER NOT NULL, parent TEXT NOT NULL ${CI}, gen INTEGER NOT NULL) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS dirs_parent ON dirs(parent);
      CREATE TABLE IF NOT EXISTS pending (root INTEGER NOT NULL, dir TEXT NOT NULL ${CI}, PRIMARY KEY (root, dir)) WITHOUT ROWID;`);
    // v2.2: the modified time at which stars and labels were last read from the file (null = not read yet).
    const cols = (this.db.prepare('PRAGMA table_info(files)').all() as { name: string }[]).map(c => c.name);
    if (!cols.includes('tags_at')) this.db.exec('ALTER TABLE files ADD COLUMN tags_at INTEGER');
  }

  /** Files on connected drives whose stars and labels have not been read since they last changed. */
  tagsTodo(limit: number): FileRef[] {
    return this.db.prepare(`SELECT f.path, f.size, f.mtime FROM files f JOIN roots r ON r.id = f.root
      WHERE r.offline = 0 AND (f.tags_at IS NULL OR f.tags_at <> f.mtime) LIMIT ?`).all(limit) as unknown as FileRef[];
  }
  tagsDone(files: FileRef[]): void {
    const up = this.db.prepare('UPDATE files SET tags_at = mtime WHERE path = ?');
    this.tx(() => { for (const f of files) up.run(f.path); });
  }

  close(): void { this.db.close(); }

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }

  // ---------- roots ----------

  roots(): RootRow[] {
    return this.db.prepare(`SELECT r.*, (SELECT COUNT(*) FROM files f WHERE f.root = r.id) AS files,
      (SELECT COUNT(*) FROM pending p WHERE p.root = r.id) AS pending FROM roots r ORDER BY r.path`).all() as unknown as RootRow[];
  }
  root(id: number): RootRow | undefined { return this.roots().find(r => r.id === id); }
  /** 1.2.6: without counting the files of every watched folder: this is asked for each folder read, and the counting
   * (tens of thousands of rows each time) kept the main process busy for minutes. */
  rootOf(p: string): RootInfo | undefined { return this.rootRows().find(r => isInside(p, r.path)); }
  private rootRows(): RootInfo[] { return this.db.prepare('SELECT * FROM roots ORDER BY path').all() as unknown as RootInfo[]; }
  /** The folders below `dir` as an index range (both ends excluded): the separator is followed by the next character. */
  private below(dir: string): [string, string] {
    const d = dir.replace(/[\\/]+$/, '');
    return [d + path.sep, d + String.fromCharCode(path.sep.charCodeAt(0) + 1)];
  }

  addRoot(dir: string): number {
    const row = this.db.prepare('SELECT id FROM roots WHERE path = ?').get(dir) as { id: number } | undefined;
    if (row) return row.id;
    return Number(this.db.prepare('INSERT INTO roots (path) VALUES (?)').run(dir).lastInsertRowid);
  }

  removeRoot(dir: string): void {
    const row = this.db.prepare('SELECT id FROM roots WHERE path = ?').get(dir) as { id: number } | undefined;
    if (!row) return;
    this.tx(() => {
      for (const t of ['files', 'dirs', 'pending']) this.db.prepare(`DELETE FROM ${t} WHERE root = ?`).run(row.id);
      this.db.prepare('DELETE FROM roots WHERE id = ?').run(row.id);
    });
  }

  /** The next pass starts over (a fresh generation) instead of resuming. */
  restart(id: number): void {
    this.tx(() => {
      this.db.prepare('DELETE FROM pending WHERE root = ?').run(id);
      this.db.prepare('UPDATE roots SET scanning = 0 WHERE id = ?').run(id);
    });
  }

  setOffline(id: number, offline: boolean): void { this.db.prepare('UPDATE roots SET offline = ? WHERE id = ?').run(offline ? 1 : 0, id); }

  // ---------- indexing ----------

  /**
   * One indexing pass over a watched folder (resumes an interrupted one). Returns 'done', 'stopped' (aborted; the
   * next call carries on) or 'offline' (the folder can't be reached now; what was indexed is kept).
   */
  async scan(id: number, ctl: ScanControl = {}): Promise<'done' | 'stopped' | 'offline'> {
    const r = this.db.prepare('SELECT * FROM roots WHERE id = ?').get(id) as unknown as RootRow | undefined;
    if (!r) return 'stopped';
    const st = await fs.promises.stat(r.path).catch(() => null);
    if (!st?.isDirectory()) { this.setOffline(id, true); return 'offline'; }
    this.setOffline(id, false);
    let gen = r.gen;
    if (!r.scanning) {
      gen = r.gen + 1;
      this.tx(() => {
        this.db.prepare('UPDATE roots SET gen = ?, scanning = 1 WHERE id = ?').run(gen, id);
        this.db.prepare('INSERT OR IGNORE INTO pending (root, dir) VALUES (?, ?)').run(id, r.path);
      });
    }
    const next = this.db.prepare('SELECT dir FROM pending WHERE root = ? LIMIT 1');
    let scanned = 0;
    const unread: string[] = [];
    for (;;) {
      if (ctl.signal?.aborted) return 'stopped';
      await ctl.gate?.();
      if (ctl.signal?.aborted) return 'stopped';
      const row = next.get(id) as { dir: string } | undefined;
      if (!row) break;
      const res = await this.readDir(row.dir, ctl.showSystem ?? false);
      // 1.2.6: there but not readable just now: what is known of it is kept.
      if (!res && await there(row.dir)) unread.push(row.dir);
      this.tx(() => {
        this.db.prepare('DELETE FROM pending WHERE root = ? AND dir = ?').run(id, row.dir);
        if (res) {
          this.apply(id, gen, row.dir, res, false);
          const add = this.db.prepare('INSERT OR IGNORE INTO pending (root, dir) VALUES (?, ?)');
          for (const d of res.subdirs) add.run(id, d);
        }
      });
      if (res) {
        scanned += res.files.length;
        ctl.onProgress?.(scanned);
        if (res.added.length) await ctl.onChange?.(row.dir, { added: res.added, removed: [] });
      }
    }
    // 1.2.6: the drive went away during the pass (unplugged, asleep): nothing is forgotten; it starts over when it is back.
    if (!(await fs.promises.readdir(r.path).then(() => true, () => false))) { this.restart(id); this.setOffline(id, true); return 'offline'; }
    if (unread.length) this.tx(() => {
      for (const d of unread) {
        const [a, b] = this.below(d);
        this.db.prepare('UPDATE files SET gen = ? WHERE root = ? AND (dir = ? OR (dir > ? AND dir < ?))').run(gen, id, d, a, b);
        this.db.prepare('UPDATE dirs SET gen = ? WHERE root = ? AND (path = ? OR (path > ? AND path < ?))').run(gen, id, d, a, b);
      }
    });
    // Anything with an older generation was not seen in this pass: deleted while nobody was watching.
    const gone = (this.db.prepare('SELECT path FROM files WHERE root = ? AND gen < ?').all(id, gen) as { path: string }[]).map(x => x.path);
    this.tx(() => {
      this.db.prepare('DELETE FROM files WHERE root = ? AND gen < ?').run(id, gen);
      this.db.prepare('DELETE FROM dirs WHERE root = ? AND gen < ?').run(id, gen);
      this.db.prepare('UPDATE roots SET scanning = 0, last_scan = ? WHERE id = ?').run(Date.now(), id);
    });
    if (gone.length) await ctl.onChange?.(r.path, { added: [], removed: gone });
    return 'done';
  }

  /** Reads one folder: its photos and videos (with size and date) and the subfolders to look into. */
  private async readDir(dir: string, showSystem: boolean) {
    let list: fs.Dirent[];
    try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return null; }
    // 1.1.3: a code project (it has a .git folder) is not walked: its test videos are not your videos. (A watched folder
    // that is itself a project is walked.)
    if (list.some(d => d.name === '.git') && !this.rootRows().some(r => same(r.path, dir))) list = [];
    const subdirs: string[] = [];
    let media: fs.Dirent[] = [];
    for (const d of list) {
      if (d.isDirectory()) { if (!skipDir(d.name, showSystem)) subdirs.push(path.join(dir, d.name)); }
      else if (d.isFile() && mediaKind(d.name) && !/\.part\.[^.]+$/i.test(d.name)) media.push(d);   // 1.1.0: a video still being written (Video editor, combine) is not indexed
    }
    const files: (FileRef & { name: string; kind: MediaKind })[] = [];
    media = await dropTsCode(dir, media);   // 1.0.14: TypeScript code is not a video
    for (let i = 0; i < media.length; i += 64) {
      const part = media.slice(i, i + 64);
      const st = await Promise.all(part.map(d => fs.promises.stat(path.join(dir, d.name)).catch(() => null)));
      part.forEach((d, j) => { const s = st[j]; if (s) files.push({ path: path.join(dir, d.name), name: d.name, kind: mediaKind(d.name)!, size: s.size, mtime: Math.floor(s.mtimeMs) }); });
    }
    const known = new Map((this.db.prepare('SELECT path, size, mtime FROM files WHERE dir = ?').all(dir) as { path: string; size: number; mtime: number }[])
      .map(r => [IS_WIN ? r.path.toLowerCase() : r.path, r]));
    const k = (p: string) => (IS_WIN ? p.toLowerCase() : p);
    const added = files.filter(f => { const o = known.get(k(f.path)); return !o || o.size !== f.size; }).map(({ path: p, size, mtime }) => ({ path: p, size, mtime }));
    const here = new Set(files.map(f => k(f.path)));
    const removed = [...known.values()].filter(r => !here.has(k(r.path))).map(r => r.path);
    return { files, subdirs, added, removed };
  }

  /** Writes what readDir found (inside a transaction). */
  private apply(root: number, gen: number, dir: string, res: NonNullable<Awaited<ReturnType<MediaIndex['readDir']>>>, removeMissing: boolean): void {
    const up = this.db.prepare(`INSERT INTO files (path, root, dir, name, kind, size, mtime, gen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(path) DO UPDATE SET root = excluded.root, dir = excluded.dir, name = excluded.name, kind = excluded.kind,
      size = excluded.size, mtime = excluded.mtime, gen = excluded.gen`);
    for (const f of res.files) up.run(f.path, root, dir, f.name, f.kind, f.size, f.mtime, gen);
    if (removeMissing) { const del = this.db.prepare('DELETE FROM files WHERE path = ?'); for (const p of res.removed) del.run(p); }
    this.db.prepare(`INSERT INTO dirs (path, root, parent, gen) VALUES (?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET root = excluded.root, gen = excluded.gen`)
      .run(dir, root, path.dirname(dir), gen);
  }

  /**
   * A folder changed (the watcher saw something): re-read it, index any new subfolders in full, and drop subfolders
   * that are gone. Returns what was added and removed.
   */
  async rescanDir(dir: string, showSystem = false): Promise<DirChange> {
    const r = this.rootOf(dir);
    const out: DirChange = { added: [], removed: [] };
    if (!r || inSkipped(dir, r.path, showSystem)) return out;
    // 1.0.9: only folders the index knows (or new ones right inside a known one). An unknown folder deep in a part
    // never walked used to be read "all the way down" on every change.
    if (!same(dir, r.path) && !this.knowsDir(dir) && !this.knowsDir(path.dirname(dir))) return out;
    if (await this.inProject(dir, r.path)) return out;   // 1.1.3: inside a code project
    const res = await this.readDir(dir, showSystem);
    if (!res) {
      // The folder itself is gone (deleted or moved away): forget it and everything below.
      // 1.2.6: not when it is the whole watched folder or its drive that is away: that one is offline, not deleted.
      if (!same(dir, r.path) && !(await there(dir)) && await there(r.path)) for (const p of this.forgetTree(dir)) out.removed.push(p);
      return out;
    }
    const gen = Math.max(1, r.gen);
    const knownSubs = (this.db.prepare('SELECT path FROM dirs WHERE parent = ?').all(dir) as { path: string }[]).map(x => x.path)
      // 1.2.6: the folder above a drive (X:\) is that drive itself: it looked like a subfolder that was gone, and the
      // whole drive was dropped from the index each time.
      .filter(k => !same(k, dir));
    const k = (p: string) => (IS_WIN ? p.toLowerCase() : p);
    const had = new Set(knownSubs.map(k)), has = new Set(res.subdirs.map(k));
    const fresh = res.subdirs.filter(d => !had.has(k(d)));
    const vanished = knownSubs.filter(d => !has.has(k(d)));
    this.tx(() => this.apply(r.id, gen, dir, res, true));
    for (const a of res.added) out.added.push(a);          // (not push(...): a huge list overflows the call stack)
    for (const p of res.removed) out.removed.push(p);
    for (const v of vanished) for (const p of this.forgetTree(v)) out.removed.push(p);
    // New subfolders (made, copied or moved in): index them now, all the way down.
    const stack = [...fresh];
    while (stack.length) {
      const d = stack.pop()!;
      const sub = await this.readDir(d, showSystem);
      if (!sub) continue;
      this.tx(() => this.apply(r.id, gen, d, sub, true));
      for (const a of sub.added) out.added.push(a);
      for (const s2 of sub.subdirs) stack.push(s2);
    }
    return out;
  }

  private knowsDir(dir: string): boolean { return !!this.db.prepare('SELECT 1 FROM dirs WHERE path = ?').get(dir); }

  /** 1.0.9: drops what earlier versions indexed inside skipped parts of a watched folder (from the change storms). */
  purgeSkipped(showSystem: boolean): number {
    let n = 0;
    for (const r of this.rootRows()) {
      const bad = (this.db.prepare('SELECT path FROM dirs WHERE root = ?').all(r.id) as { path: string }[]).map(x => x.path).filter(d => inSkipped(d, r.path, showSystem));
      if (!bad.length) continue;
      this.tx(() => {
        const delF = this.db.prepare('DELETE FROM files WHERE dir = ?'), delD = this.db.prepare('DELETE FROM dirs WHERE path = ?');
        for (const d of bad) { n += Number(delF.run(d).changes); delD.run(d); }
      });
    }
    return n;
  }

  /** 1.0.14: drops .ts files earlier versions indexed as videos that are TypeScript code. Returns those removed. */
  async purgeTsCode(): Promise<string[]> {
    const rows = this.db.prepare("SELECT path, size, mtime FROM files WHERE kind = 'video' AND lower(path) LIKE '%.ts'").all() as unknown as FileRef[];
    const bad: string[] = [];
    for (const r of rows) if (!(await isTsVideo(r.path, r.size, r.mtime))) bad.push(r.path);
    if (bad.length) this.tx(() => { const del = this.db.prepare('DELETE FROM files WHERE path = ?'); for (const p of bad) del.run(p); });
    return bad;
  }

  /** Removes a folder and everything below it from the index; returns the files removed. */
  private forgetTree(dir: string): string[] {
    // 1.2.6: looked up by range in the index of folders (it read the whole table three times for each folder gone).
    const [a, b] = this.below(dir);
    const gone = (this.db.prepare('SELECT path FROM files WHERE dir = ? OR (dir > ? AND dir < ?)').all(dir, a, b) as { path: string }[]).map(x => x.path);
    this.tx(() => {
      this.db.prepare('DELETE FROM files WHERE dir = ? OR (dir > ? AND dir < ?)').run(dir, a, b);
      this.db.prepare('DELETE FROM dirs WHERE path = ? OR (path > ? AND path < ?)').run(dir, a, b);
    });
    return gone;
  }

  // ---------- questions ----------

  /** LIB-07 across watched folders: name words (all must match), type, optional folder; newest first. */
  query(o: { text?: string; kind?: MediaKind | 'all'; under?: string | null; limit?: number; paths?: Set<string> | null }): { items: MediaEntry[]; total: number } {
    const where: string[] = [];
    const args: (string | number)[] = [];
    for (const w of (o.text ?? '').toLowerCase().split(/\s+/).filter(Boolean)) {
      where.push(`name LIKE ? ESCAPE '\\'`);
      args.push(`%${w.replace(/[\\%_]/g, m => '\\' + m)}%`);
    }
    if (o.kind && o.kind !== 'all') { where.push('kind = ?'); args.push(o.kind); }
    if (o.under) {
      const pre = o.under.replace(/[\\/]+$/, '') + path.sep;
      where.push(`(dir = ? OR substr(dir, 1, ?) = ? ${CI})`);
      args.push(o.under.replace(/[\\/]+$/, ''), pre.length, pre);
    }
    const sql = `FROM files ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`;
    let rows = this.db.prepare(`SELECT path, name, kind, size, mtime ${sql} ORDER BY mtime DESC`).all(...args) as unknown as MediaEntry[];
    if (o.paths) rows = rows.filter(r => o.paths!.has(IS_WIN ? r.path.toLowerCase() : r.path));
    const total = rows.length;
    return { items: o.limit ? rows.slice(0, o.limit) : rows, total };
  }

  /** 1.2.0 Home dashboard: how many photos and videos, and their size. */
  totals(): { kind: string; n: number; bytes: number }[] {
    return this.db.prepare('SELECT kind, COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM files GROUP BY kind').all() as unknown as { kind: string; n: number; bytes: number }[];
  }

  /** 1.2.1 Home: the newest photos and videos. */
  newest(limit: number): MediaEntry[] {
    return this.db.prepare('SELECT f.path, f.name, f.kind, f.size, f.mtime FROM files f JOIN roots r ON r.id = f.root WHERE r.offline = 0 ORDER BY f.mtime DESC LIMIT ?').all(limit) as unknown as MediaEntry[];
  }

  /** 1.2.2 (PIX-5): indexed folders with this name (for matching People Portfolio's photo folders). */
  dirsNamed(name: string, limit = 5): string[] {
    const tail = path.sep + name;
    // Folders (a People Portfolio folder often holds only sub-folders), shortest path first.
    return (this.db.prepare(`SELECT d.path AS dir FROM dirs d JOIN roots r ON r.id = d.root WHERE r.offline = 0 AND substr(d.path, -?) = ? ${CI} ORDER BY length(d.path) LIMIT ?`).all(tail.length, tail, limit) as { dir: string }[]).map(r => r.dir);
  }

  /** 1.2.2 (PIX-2) Home slideshow: random photos, optionally under one folder. */
  randomImages(limit: number, under?: string | null): MediaEntry[] {
    const args: (string | number)[] = [];
    let where = "r.offline = 0 AND f.kind = 'image'";
    if (under) { const base = under.replace(/[\\/]+$/, ''); const pre = base + path.sep; where += ` AND (f.dir = ? OR substr(f.dir, 1, ?) = ? ${CI})`; args.push(base, pre.length, pre); }
    return this.db.prepare(`SELECT f.path, f.name, f.kind, f.size, f.mtime FROM files f JOIN roots r ON r.id = f.root WHERE ${where} ORDER BY RANDOM() LIMIT ?`).all(...args, limit) as unknown as MediaEntry[];
  }

  /** Indexed files of this size (to find where a labelled file went). */
  bySize(size: number): FileRef[] {
    return this.db.prepare('SELECT path, size, mtime FROM files WHERE size = ?').all(size) as unknown as FileRef[];
  }

  /**
   * 1.1.3: is this folder inside a code project (a folder with .git, below the watched folder)? Asked for changes
   * deep inside one; answers kept 10 minutes.
   */
  private projectCache = new Map<string, { at: number; yes: boolean }>();
  async inProject(dir: string, root: string): Promise<boolean> {
    for (let d = dir; !same(d, root) && isInside(d, root); d = path.dirname(d)) {
      const c = this.projectCache.get(d);
      const yes = c && Date.now() - c.at < 600_000 ? c.yes : await there(path.join(d, '.git'));
      if (!c || c.yes !== yes) this.projectCache.set(d, { at: Date.now(), yes });
      if (yes) return true;
      if (path.dirname(d) === d) break;
    }
    return false;
  }

  /** 1.1.3: photos and videos indexed by earlier versions inside code projects go. Returns those removed. */
  async purgeProjects(): Promise<string[]> {
    const gone: string[] = [];
    for (const r of this.rootRows()) {
      const bad: string[] = [];
      for (const d of this.mediaDirs(r.path)) if (!same(d, r.path) && await this.inProject(d, r.path)) bad.push(d);
      if (!bad.length) continue;
      this.tx(() => {
        const list = this.db.prepare('SELECT path FROM files WHERE dir = ?'), del = this.db.prepare('DELETE FROM files WHERE dir = ?');
        for (const d of bad) { for (const x of list.all(d) as { path: string }[]) gone.push(x.path); del.run(d); }
      });
    }
    return gone;
  }

  /** 1.1.2: the folders of a watched folder that hold photos or videos (what a quick re-check reads). */
  mediaDirs(root: string): string[] {
    const r = this.rootOf(root);
    return r ? (this.db.prepare('SELECT DISTINCT dir FROM files WHERE root = ?').all(r.id) as { dir: string }[]).map(x => x.dir) : [];
  }

  has(p: string): boolean { return !!this.db.prepare('SELECT 1 FROM files WHERE path = ?').get(p); }

  /** The app renamed or moved a file inside watched folders: keep the index in step without waiting for the watcher. */
  moved(from: string, to: string, size: number, mtime: number): void {
    const r = this.rootOf(to);
    this.tx(() => {
      this.db.prepare('DELETE FROM files WHERE path = ?').run(from);
      const k = mediaKind(to);
      if (r && k) this.db.prepare(`INSERT OR REPLACE INTO files (path, root, dir, name, kind, size, mtime, gen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(to, r.id, path.dirname(to), path.basename(to), k, size, Math.floor(mtime), Math.max(1, r.gen));
    });
  }
}
