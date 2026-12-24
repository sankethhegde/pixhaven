// 1.2.5 (PIX-20): "Learn from sorted folders". The user already has a folder per person, named after them. PixHaven
// reads the photos in there and remembers who is who; no photo is moved, renamed or changed.
//  • Whose folder it is: the face seen in the most photos of the folder (a group photo has other faces too). A photo
//    with a single face counts for that person as well when it is not clearly somebody else.
//  • Other faces in those photos are matched with everyone known in the same main folder, by the usual grouping
//    (pipeline.ts groupFolder), and the photo is then shown in that person's folder too (people-manifest.ts).
//  • A folder where nobody stands out ("Trip to Goa") is not a person's folder: left out and reported.
// No Electron imports.
import fs from 'node:fs';
import path from 'node:path';
import type { LearnDir, LearnResult } from '../../shared/types';
import { type Db, blobToEmb, nextPersonNum, tx } from '../db';
import { isImageFile } from '../image-io';
import { cluster, nearestK, type ClusterFace, type FaceSet } from '../faces/cluster';
import { FACE_MODEL } from '../faces/detect';
import { groupFolder } from '../faces/pipeline';
import { NO_FACES_DIR, UNSORTED_DIR } from './plan';
import { addShown } from './people-manifest';

const low = (p: string) => p.toLowerCase();
const SOLO_BELOW = 0.15;    // a photo's only face joins the folder's person down to threshold − this
const MIXED_MIN = 4;        // with this many photos with faces…
const MIXED_SHARE = 0.4;    // …the folder's person must be in at least this share of them

/** The person folders in `root`, with how many photos each holds. `root` itself when it holds photos and no folders. */
export async function personFolders(root: string): Promise<{ root: string; dirs: { dir: string; name: string; photos: number }[] }> {
  const list = (d: string) => fs.promises.readdir(d, { withFileTypes: true }).catch(() => [] as fs.Dirent[]);
  const count = async (d: string): Promise<number> => {
    let n = 0;
    for (const e of await list(d)) {
      if (e.isDirectory()) { if (!e.name.startsWith('.')) n += await count(path.join(d, e.name)); }
      else if (e.isFile() && isImageFile(e.name)) n++;
    }
    return n;
  };
  const top = await list(root);
  const subs = top.filter(e => e.isDirectory() && !e.name.startsWith('.') && ![UNSORTED_DIR, NO_FACES_DIR].some(x => low(x) === low(e.name)));
  const dirs: { dir: string; name: string; photos: number }[] = [];
  for (let i = 0; i < subs.length; i += 16) {
    dirs.push(...await Promise.all(subs.slice(i, i + 16).map(async e => ({ dir: path.join(root, e.name), name: e.name, photos: await count(path.join(root, e.name)) }))));
  }
  const found = dirs.filter(d => d.photos > 0).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  if (found.length || path.dirname(root) === root) return { root, dirs: found };
  const own = top.filter(e => e.isFile() && isImageFile(e.name)).length;
  return own ? { root: path.dirname(root), dirs: [{ dir: root, name: path.basename(root), photos: own }] } : { root, dirs: [] };
}

/** Which of them PixHaven knows already as somebody's folder. */
export function markKnown(db: Db, fid: number | null, dirs: { dir: string; name: string; photos: number }[]): LearnDir[] {
  const known = new Set(fid == null ? [] : (db.prepare('SELECT dir FROM people WHERE folder_id = ? AND dir IS NOT NULL').all(fid) as { dir: string }[]).map(r => low(r.dir)));
  return dirs.map(d => ({ ...d, known: known.has(low(d.dir)) }));
}

export interface FolderFace extends ClusterFace { area: number }

/** Whose folder is this? The ids of the faces that are its person, or null when nobody stands out. */
export function folderPerson(faces: FolderFace[], threshold: number): number[] | null {
  if (!faces.length) return null;
  const byId = new Map(faces.map(f => [f.id, f]));
  const perPhoto = new Map<number, number>();
  for (const f of faces) perPhoto.set(f.imageId, (perPhoto.get(f.imageId) ?? 0) + 1);
  const groups = cluster(faces.map(f => ({ ...f, anchor: null })), threshold).groups.map(g => {
    const list = g.faceIds.map(id => byId.get(id)!);
    return { list, photos: new Set(list.map(f => f.imageId)).size, solo: list.filter(f => perPhoto.get(f.imageId) === 1).length, area: list.reduce((a, f) => a + f.area, 0) };
  });
  // Most photos first; on a tie the one photographed alone, then the biggest faces.
  groups.sort((a, b) => b.photos - a.photos || b.solo - a.solo || b.area - a.area);
  const main = groups[0]?.list ?? [faces.reduce((a, f) => (f.area > a.area ? f : a))];
  const set: FaceSet = { sum: new Float32Array(0), n: main.length, members: main.map(f => f.emb) };
  const mine = new Set(main.map(f => f.id));
  for (const f of faces) {
    if (mine.has(f.id) || perPhoto.get(f.imageId) !== 1) continue;
    if (nearestK(f.emb, set, 3) >= threshold - SOLO_BELOW) mine.add(f.id);
  }
  const photos = new Set([...mine].map(id => byId.get(id)!.imageId)).size;
  if (perPhoto.size >= MIXED_MIN && photos / perPhoto.size < MIXED_SHARE) return null;
  return [...mine];
}

/** After the scan: people made from the folders, everyone else matched, group photos shown in both folders. */
export function learnPeople(db: Db, fid: number, root: string, dirs: string[], threshold: number, onProgress: (done: number, total: number) => void = () => {}): LearnResult {
  const want = new Map(dirs.map(d => [low(d), d]));
  const dirOf = (file: string): string | null => {
    for (let d = path.dirname(file); ; d = path.dirname(d)) {
      if (want.has(low(d))) return low(d);
      if (path.dirname(d) === d || d.length < root.length) return null;
    }
  };
  const byDir = new Map<string, (FolderFace & { pid: number | null; keep: number | null })[]>(dirs.map(d => [low(d), []]));
  for (const r of db.prepare(`SELECT f.id, f.image_id, f.emb, f.quality, f.w * f.h AS area, i.path, p.id AS pid, p.keep FROM faces f
      JOIN images i ON i.id = f.image_id LEFT JOIN people p ON p.id = f.person_id
      WHERE i.folder_id = ? AND f.usable = 1 AND f.removed = 0 AND f.emb IS NOT NULL AND f.model = ?`).iterate(fid, FACE_MODEL) as Iterable<any>) {
    const d = dirOf(r.path);
    if (d) byDir.get(d)!.push({ id: r.id, imageId: r.image_id, emb: blobToEmb(r.emb), quality: r.quality ?? 1, area: r.area ?? 0, pid: r.pid, keep: r.keep });
  }
  const res: LearnResult = { people: [], mixed: [], noFaces: [], linked: 0, others: 0 };
  const existing = new Map((db.prepare('SELECT id, dir FROM people WHERE folder_id = ? AND dir IS NOT NULL').all(fid) as { id: number; dir: string }[]).map(p => [low(p.dir), p.id]));
  let done = 0;
  for (const [k, faces] of byDir) {
    const dir = want.get(k)!, name = path.basename(dir);
    const own = faces.length ? folderPerson(faces, threshold) : null;
    if (!own) { (faces.length ? res.mixed : res.noFaces).push(name); onProgress(++done, byDir.size); continue; }
    const byId = new Map(faces.map(f => [f.id, f]));
    tx(db, () => {
      let pid = existing.get(k);
      if (pid == null) {
        pid = Number(db.prepare('INSERT INTO people (folder_id, num, dir, keep) VALUES (?, ?, ?, 1)').run(fid, nextPersonNum(db, fid), dir).lastInsertRowid);
        existing.set(k, pid);
      } else db.prepare('UPDATE people SET keep = 1 WHERE id = ?').run(pid);
      const set = db.prepare('UPDATE faces SET person_id = ? WHERE id = ?');
      // Faces an earlier sort or the user gave to somebody stay theirs.
      for (const id of own) if (!byId.get(id)!.keep) set.run(pid, id);
      db.prepare('INSERT OR IGNORE INTO sort_dirs (folder_id, dir) VALUES (?, ?)').run(fid, dir);
    });
    res.people.push({ name, photos: new Set(own.map(id => byId.get(id)!.imageId)).size });
    onProgress(++done, byDir.size);
  }
  groupFolder(db, fid, threshold);

  // A photo in Ravi's folder with Meera in it too: Meera's folder shows it from there.
  const sortId = Number(db.prepare("INSERT INTO sorts (folder_id, created, state, summary, kind) VALUES (?, ?, 'done', ?, 'learn')")
    .run(fid, Date.now(), `Learned ${res.people.length} people from their folders`).lastInsertRowid);
  const items: { dir: string; file: string }[] = [];
  const files = new Set<string>();
  for (const r of db.prepare(`SELECT DISTINCT i.path, p.dir FROM faces f JOIN images i ON i.id = f.image_id JOIN people p ON p.id = f.person_id
      WHERE i.folder_id = ? AND f.removed = 0 AND p.dir IS NOT NULL`).all(fid) as { path: string; dir: string }[]) {
    const home = dirOf(r.path);
    if (!home || low(r.path).startsWith(low(r.dir) + path.sep)) continue;
    items.push({ dir: r.dir, file: r.path }); files.add(r.path);
  }
  addShown(root, sortId, items);
  res.linked = files.size;
  res.others = (db.prepare('SELECT COUNT(*) AS n FROM people WHERE folder_id = ? AND dir IS NULL').get(fid) as { n: number }).n;
  return res;
}
