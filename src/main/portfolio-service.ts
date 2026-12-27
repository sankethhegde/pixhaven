// 1.2.2 (PIX-5): People Portfolio, read from its own backups. People Portfolio (a browser app) writes
// people-backup-<date>.json into a folder of the user's choosing; PixHaven reads the newest one (again only when it
// changes) and shows the person whose name matches a label of the playing video. Nothing is ever written back.
//
// Photos: People Portfolio keeps a photo as { source, ref }.
//   local   "<folderId>/<path inside it>": the folder was picked in the browser, which never tells anyone where it is
//           on disk, so the user matches each folder (shown by its name) to one here once; a folder of that name in the
//           library is offered first.
//   server  "<shareId>/<path>": Attic, the same shares PixHaven's Attic tab uses (attic://<share>/<path>).
//   gdrive  a Google Drive file id: not reachable from here; the person shows with their initials.
import fs from 'node:fs';
import path from 'node:path';
import type { PortfolioFolder, PortfolioPerson, PortfolioSettings, PortfolioStatus } from '@shared/types';
import { atticPath } from './attic/client';

let note: (text: string) => void = () => {};
/** Where to log (this file has no Electron imports, so it can be tested). */
export const setLog = (f: typeof note) => { note = f; };

const FILE_RE = /^people-backup-.*\.json$/i;

interface PhotoRef { source: 'local' | 'gdrive' | 'server'; ref: string }
interface PPerson {
  id: string; name: string; photo?: PhotoRef; photos?: PhotoRef[]; marked?: PhotoRef[]; folder?: { source: string; folderId: string; name: string };
  labelIds?: string[]; socialLinks?: { platform: string; url: string; title?: string }[];
  bio?: string; nationality?: string; birthYear?: number;
}
interface PExport { app: string; version: number; exportedAt: string; labels: { id: string; name: string }[]; people: PPerson[] }

let cache: { file: string; mtime: number; data: PExport } | null = null;

/** The newest backup in the folder (by the date in its name, then by when it was written). */
export function newestBackup(dir: string): string | null {
  let names: string[];
  try { names = fs.readdirSync(dir).filter(n => FILE_RE.test(n)); } catch { return null; }
  const withTime = names.map(n => { try { return { n, t: fs.statSync(path.join(dir, n)).mtimeMs }; } catch { return null; } }).filter(Boolean) as { n: string; t: number }[];
  withTime.sort((a, b) => b.t - a.t || b.n.localeCompare(a.n));
  return withTime[0] ? path.join(dir, withTime[0].n) : null;
}

/** Reads (or reuses) the newest backup. Throws with a message for the user. */
export function load(dir: string): PExport {
  const file = newestBackup(dir);
  if (!file) throw new Error('No People Portfolio backups in this folder (people-backup-….json). Turn on automatic backups to this folder in People Portfolio.');
  const mtime = fs.statSync(file).mtimeMs;
  if (cache && cache.file === file && cache.mtime === mtime) return cache.data;
  let data: PExport;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')) as PExport; } catch { throw new Error(`${path.basename(file)} could not be read as a backup.`); }
  if (data?.app !== 'people-portfolio' || !Array.isArray(data.people)) throw new Error(`${path.basename(file)} is not a People Portfolio backup.`);
  data.labels ??= [];
  cache = { file, mtime, data };
  note(`People Portfolio: read ${data.people.length} people from ${path.basename(file)}`);
  return data;
}

const refsOf = (p: PPerson): PhotoRef[] => [p.photo, ...(p.photos ?? [])].filter((r): r is PhotoRef => !!r && typeof r.ref === 'string');
const localId = (ref: string) => (ref.startsWith('idb:') ? null : ref.split('/').filter(Boolean)[0] ?? null);

/** The local photo folders the backup uses, with their names (from people's linked folders) and the match here. */
export function folders(s: PortfolioSettings, dirsNamed: (name: string) => string[]): PortfolioStatus {
  const base: PortfolioStatus = { dir: s.dir, file: null, exportedAt: null, people: 0, folders: [] };
  if (!s.dir) return base;
  let data: PExport;
  try { data = load(s.dir); } catch (e) { return { ...base, error: (e as Error).message }; }
  const names = new Map<string, string>();
  const count = new Map<string, number>();
  for (const p of data.people) {
    if (p.folder?.source === 'local' && p.folder.folderId) {
      const id = localId(p.folder.folderId);
      // A linked folder may be a sub-folder ("<root>/<sub>"): its own name is only the root's when it is the root.
      if (id && p.folder.folderId === id) names.set(id, p.folder.name);
      else if (id && !names.has(id)) count.set(id, count.get(id) ?? 0);
    }
    for (const r of refsOf(p)) if (r.source === 'local') { const id = localId(r.ref); if (id) count.set(id, (count.get(id) ?? 0) + 1); }
  }
  const ids = [...new Set([...names.keys(), ...count.keys()])];
  const list: PortfolioFolder[] = ids.map(id => {
    const name = names.get(id) ?? '';
    const suggested = !s.folders[id] && name ? dirsNamed(name)[0] ?? null : null;
    return { id, name, path: s.folders[id] ?? null, suggested, photos: count.get(id) ?? 0 };
  }).sort((a, b) => b.photos - a.photos);
  return { ...base, file: cache?.file ?? null, exportedAt: data.exportedAt ?? null, people: data.people.length, folders: list };
}

/** 1.2.7 (PIX-23): photo folders not matched yet that are a sorted folder sent from PixHaven: the one holding every
 *  person folder linked in it. null: nothing new. */
export function matchSent(s: PortfolioSettings): Record<string, string> | null {
  if (!s.dir || !s.sent?.length) return null;
  let data: PExport;
  try { data = load(s.dir); } catch { return null; }
  const subs = new Map<string, Set<string>>();
  for (const p of data.people) {
    if (p.folder?.source !== 'local' || !p.folder.folderId) continue;
    const [id, ...rest] = p.folder.folderId.split('/').filter(Boolean);
    if (id && rest.length && !s.folders[id]) subs.set(id, (subs.get(id) ?? new Set()).add(rest.join('/')));
  }
  const found: Record<string, string> = {};
  for (const [id, set] of subs) {
    const root = s.sent.find(r => [...set].slice(0, 20).every(f => fs.existsSync(path.join(r, ...f.split('/')))));
    if (root) found[id] = root;
  }
  return Object.keys(found).length ? found : null;
}

const norm = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const img = (p: string) => `clearup://img/${encodeURIComponent(p)}`;

/** People whose name is one of these labels (the video's), in the order of the labels. */
export function match(s: PortfolioSettings, labelNames: string[]): PortfolioPerson[] {
  if (!s.dir || !labelNames.length) return [];
  let data: PExport;
  try { data = load(s.dir); } catch { return []; }
  const byName = new Map<string, PPerson>();
  for (const p of data.people) if (p.name) byName.set(norm(p.name), p);
  const labelName = new Map(data.labels.map(l => [l.id, l.name]));
  const out: PortfolioPerson[] = [];
  const seen = new Set<string>();
  for (const label of labelNames) {
    const p = byName.get(norm(label));
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id);
    const { photo, note } = photoFor(p, s);
    out.push({
      id: p.id, name: p.name, bio: p.bio?.trim() || null,
      age: p.birthYear ? new Date().getFullYear() - p.birthYear : null,
      nationality: p.nationality?.trim() || null,
      labels: (p.labelIds ?? []).map(id => labelName.get(id)).filter((n): n is string => !!n),
      links: (p.socialLinks ?? []).filter(l => typeof l.url === 'string' && /^https?:\/\//i.test(l.url)),
      photo, photoNote: note, label, marked: markedFor(p, s),
    });
  }
  return out;
}

/** One photo as a URL PixHaven can show, or why not. */
function resolve(r: PhotoRef, s: PortfolioSettings): { url: string | null; note: string | null } {
  if (r.source === 'server') {
    const i = r.ref.indexOf('/');
    return { url: i > 0 ? img(atticPath(r.ref.slice(0, i), r.ref.slice(i + 1))) : null, note: null };
  }
  if (r.source === 'local') {
    const [id, ...rest] = r.ref.split('/').filter(Boolean);
    const root = id ? s.folders[id] : undefined;
    if (!root) return { url: null, note: 'Match People Portfolio’s photo folders in Settings → People Portfolio to show photos.' };
    const file = path.join(root, ...rest);
    return { url: fs.existsSync(file) ? img(file) : null, note: null };
  }
  return { url: null, note: 'Their photo is in Google Drive, which PixHaven does not read.' };
}

/** The first of the person's photos that can be shown here (the cover photo first). */
function photoFor(p: PPerson, s: PortfolioSettings): { photo: string | null; note: string | null } {
  let note: string | null = null;
  for (const r of refsOf(p)) {
    const { url, note: n } = resolve(r, s);
    if (url) return { photo: url, note: null };
    note ??= n;
  }
  return { photo: null, note };
}

/** 1.2.3 (PIX-7): the photos marked in People Portfolio (its "Marked" strip), in the order they were marked; only
 *  those reachable from here (Google Drive ones and unmatched folders are left out), at most 40. */
function markedFor(p: PPerson, s: PortfolioSettings): string[] {
  const list = Array.isArray(p.marked) ? p.marked.filter((r): r is PhotoRef => !!r && typeof r.ref === 'string') : [];
  const out: string[] = [];
  for (const r of list) {
    const { url } = resolve(r, s);
    if (url && !out.includes(url)) out.push(url);
    if (out.length >= 40) break;
  }
  return out;
}

export const _test = { norm, refsOf, localId, reset: () => { cache = null; } };
