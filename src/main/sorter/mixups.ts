// 1.2.7 (PIX-24) Photos → "Check for mix-ups": looks through a sorted folder's people again with today's matching.
//   split  a person's folder holds a group of photos that is someone else (as wholes the two are not alike): it can go to
//          the person it clearly is, or into a folder of its own.
//   same   a person who looks like another one (a few photos from the side, another look): can join them.
// One person (1.2.8, PIX-26): that folder in detail against all the others: also groups of a few photos and single photos
// that clearly are another person, and everyone in the sorted folder who looks like this person.
// Nothing changes until the user picks; then photos move through mergePerson (labels, names inside, group photos follow)
// and everything can be put back (undo is kept in <folder>/.clearup/mixup-undo.json). Two people the user named are
// never suggested as the same person. Runs in the sort worker. No Electron imports.
import fs from 'node:fs';
import path from 'node:path';
import type { MixApplyResult, MixFinding, MixPick } from '../../shared/types';
import { type Db, blobToEmb } from '../db';
import { FACE_MODEL } from '../faces/detect';
import { alike, cluster, dot, nearestK, tune, WEAK, type FaceSet } from '../faces/cluster';
import { AUTO_NAME } from './combine';
import { mergePerson } from './merge-person';
import { personLabel } from './plan';

const MIN_PHOTOS = 5;        // a group of fewer photos is not reported as someone else
const SURE_SAME = 0.6;       // two folders this alike as wholes: the same person (different named people: at most 0.46)
const LEAD = 0.07;           // a few photos: this much closer to one person than to the next
const CLOSEST = 12;          // people compared face by face
const PHOTO_LEAD = 0.12;     // one photo: this much closer to another person than to the rest of its own folder
const NEAR = 60;             // faces of a person used for the closest-face check

interface F { id: number; imageId: number; emb: Float32Array; quality: number }
interface Row { id: number; num: number; dir: string | null }
interface Someone extends FaceSet { id: number; label: string; named: boolean; faces: F[]; images: Set<number>; near: FaceSet }

const setOf = (faces: F[]): FaceSet => {
  const sum = new Float32Array(faces[0]?.emb.length ?? 512);
  for (const f of faces) for (let i = 0; i < sum.length; i++) sum[i] += f.emb[i];
  return { sum, n: faces.length, members: faces.map(f => f.emb) };
};
const spread = <T>(a: T[], n: number): T[] => (a.length <= n ? a : Array.from({ length: n }, (_, i) => a[Math.floor((i * a.length) / n)]));

function table(db: Db): void { db.exec('CREATE TABLE IF NOT EXISTS mix_ok (key TEXT PRIMARY KEY)'); }
/** "Not a mix-up": not suggested again. */
export function dismiss(db: Db, key: string): void { table(db); db.prepare('INSERT OR IGNORE INTO mix_ok (key) VALUES (?)').run(key); }

export function findMixups(db: Db, fid: number, threshold: number, onProgress?: (done: number, total: number) => void, only: number | null = null): MixFinding[] {
  table(db);
  const ok = new Set((db.prepare('SELECT key FROM mix_ok').all() as { key: string }[]).map(r => r.key));
  const rows = db.prepare('SELECT id, num, dir FROM people WHERE folder_id = ? AND dir IS NOT NULL').all(fid) as unknown as Row[];
  const get = db.prepare(`SELECT id, image_id, emb, quality FROM faces WHERE person_id = ? AND removed = 0 AND usable = 1 AND emb IS NOT NULL AND model = ? ORDER BY id`);
  const all: Someone[] = [];
  for (const r of rows) {
    const faces = (get.all(r.id, FACE_MODEL) as { id: number; image_id: number; emb: Uint8Array; quality: number | null }[])
      .map(f => ({ id: f.id, imageId: f.image_id, emb: blobToEmb(f.emb), quality: f.quality ?? 1 }));
    if (!faces.length) continue;
    const label = personLabel(r), clear = faces.filter(f => f.quality >= WEAK);
    all.push({ ...setOf(faces), id: r.id, label, named: !AUTO_NAME.test(label), faces, images: new Set(faces.map(f => f.imageId)), near: setOf(spread(clear.length ? clear : faces, NEAR)) });
  }
  const big = all.filter(p => p.images.size > tune.SMALL_MAX);
  const show = (faces: F[]) => spread([...faces].sort((a, b) => b.quality - a.quality).slice(0, 24), 6).map(f => f.id);

  /** The person a set of faces clearly is, or null. */
  const whoIs = (g: FaceSet, images: Set<number>, not: number, lead: number): Someone | null => {
    let best: Someone | null = null, b1 = -1, b2 = -1;
    const m = spread(g.members, 20);
    // Face by face only with the few who are closest on average.
    const few = big.filter(p => p.id !== not).map(p => ({ p, a: dot(g.sum, p.sum) / (g.n * p.n) })).sort((x, y) => y.a - x.a).slice(0, CLOSEST);
    for (const { p } of few) {
      let t = 0;
      for (const e of m) t += nearestK(e, p.near, 3);
      t /= m.length;
      if (t > b1) { b2 = b1; b1 = t; best = p; } else if (t > b2) b2 = t;
    }
    if (!best || b1 < threshold - tune.SMALL_BELOW || b1 - b2 < lead || (alike(g, best) ?? 1) < tune.ALIKE) return null;
    for (const i of images) if (best.images.has(i)) return null;      // both in one photo: two people
    return best;
  };

  /** Single photos of a person that are clearly someone else, together per person they are. */
  const singles = (p: Someone, taken: Set<number>): MixFinding[] => {
    const facesIn = new Map<number, number>(), to = new Map<number, { who: Someone; faces: F[] }>();
    for (const f of p.faces) facesIn.set(f.imageId, (facesIn.get(f.imageId) ?? 0) + 1);
    const sample = spread(p.faces, 400);
    for (const f of p.faces) {
      if (f.quality < WEAK || taken.has(f.imageId) || facesIn.get(f.imageId)! > 1) continue;
      const own = nearestK(f.emb, { ...p, members: sample.filter(x => x.id !== f.id).map(x => x.emb) }, 3);
      if (own >= 1 - PHOTO_LEAD) continue;
      const few = big.filter(o => o.id !== p.id && !o.images.has(f.imageId)).map(o => ({ o, a: dot(f.emb, o.sum) / o.n })).sort((x, y) => y.a - x.a).slice(0, CLOSEST);
      let who: Someone | null = null, b1 = -1, b2 = -1;
      for (const { o } of few) { const t = nearestK(f.emb, o.near, 3); if (t > b1) { b2 = b1; b1 = t; who = o; } else if (t > b2) b2 = t; }
      if (!who || b1 < threshold || b1 - own < PHOTO_LEAD || b1 - b2 < LEAD) continue;
      to.set(who.id, { who, faces: [...(to.get(who.id)?.faces ?? []), f] });
    }
    const out: MixFinding[] = [];
    for (const { who, faces } of to.values()) {
      const key = `photo:${p.id}:${who.id}:${Math.min(...faces.map(f => f.id))}`;
      if (ok.has(key)) continue;
      const mine = new Set(faces.map(f => f.id));
      out.push({ key, kind: 'split', personId: p.id, label: p.label, photos: p.images.size, imageIds: faces.map(f => f.imageId), toId: who.id, toLabel: who.label, score: 0, faceIds: show(faces), otherFaceIds: show(p.faces.filter(f => !mine.has(f.id))) });
    }
    return out;
  };

  const splits: MixFinding[] = [], same: MixFinding[] = [];
  let done = 0;
  for (const p of all) {
    onProgress?.(done++, all.length);
    const mineOnly = p.id === only;
    if (mineOnly || (only === null && p.images.size >= 2 * MIN_PHOTOS)) {
      const byId = new Map(p.faces.map(f => [f.id, f]));
      const groups = cluster(p.faces.map(f => ({ id: f.id, imageId: f.imageId, emb: f.emb, quality: f.quality })), threshold).groups
        .map(g => g.faceIds.map(id => byId.get(id)!)).sort((a, b) => b.length - a.length);
      const main = setOf(groups[0]);
      for (const g of groups.slice(1)) {
        // A photo that also has another face of this folder's person stays: the two can't be told apart by photo.
        const mine = new Set(g.map(f => f.id));
        const both = new Set(p.faces.filter(f => !mine.has(f.id)).map(f => f.imageId));
        const images = new Set(g.map(f => f.imageId).filter(i => !both.has(i))), s = setOf(g), like = alike(main, s);
        if (images.size < (mineOnly ? 2 : MIN_PHOTOS) || (like === null && !mineOnly) || (like !== null && like >= tune.ALIKE)) continue;
        const key = `split:${p.id}:${Math.min(...g.map(f => f.id))}`;
        if (ok.has(key)) continue;
        const to = whoIs(s, images, p.id, LEAD);
        // Too few photos to say they are a stranger (they may be this person from the side): only when it is clear who.
        if (!to && (like === null || images.size < MIN_PHOTOS)) continue;
        splits.push({ key, kind: 'split', personId: p.id, label: p.label, photos: p.images.size, imageIds: [...images], toId: to?.id ?? null, toLabel: to?.label ?? null, score: like ?? 0, faceIds: show(g), otherFaceIds: show(groups[0]) });
      }
      if (mineOnly) splits.push(...singles(p, new Set(splits.flatMap(f => f.imageIds))));
    }
    if (!p.named && p.images.size <= tune.SMALL_MAX) {
      const to = whoIs(p, p.images, p.id, LEAD);
      const key = `same:${p.id}:${to?.id}`;
      if (to && !ok.has(key) && (only === null || mineOnly || to.id === only)) same.push({ key, kind: 'same', personId: p.id, label: p.label, photos: p.images.size, imageIds: [...p.images], toId: to.id, toLabel: to.label, score: 0, faceIds: show(p.faces), otherFaceIds: show(to.faces) });
    }
  }
  // Bigger folders of one person: the smaller joins the bigger, or the one that has a name.
  const gone = new Set<number>();
  for (let i = 0; i < big.length; i++) for (let j = i + 1; j < big.length; j++) {
    const a = big[i], b = big[j];
    if (only !== null && a.id !== only && b.id !== only) continue;
    if ((a.named && b.named) || gone.has(a.id) || gone.has(b.id)) continue;
    const like = alike(a, b);
    if (like === null || like < SURE_SAME) continue;
    const [from, to] = a.named ? [b, a] : b.named ? [a, b] : a.images.size >= b.images.size ? [b, a] : [a, b];
    let shared = 0; for (const x of from.images) if (to.images.has(x)) shared++;
    const key = `same:${from.id}:${to.id}`;
    if (shared || ok.has(key)) continue;
    gone.add(from.id);
    same.push({ key, kind: 'same', personId: from.id, label: from.label, photos: from.images.size, imageIds: [...from.images], toId: to.id, toLabel: to.label, score: like, faceIds: show(from.faces), otherFaceIds: show(to.faces) });
  }
  onProgress?.(all.length, all.length);
  const most = (a: MixFinding, b: MixFinding) => b.imageIds.length - a.imageIds.length;
  return [...splits.sort(most), ...same.sort(most)];
}

interface Step { from: number; was: { num: number; dir: string | null }; to: number; imageIds: number[] }
const undoFile = (root: string) => path.join(root, '.clearup', 'mixup-undo.json');
const rootOf = (db: Db, fid: number) => (db.prepare('SELECT path FROM folders WHERE id = ?').get(fid) as { path: string }).path;
export const canUndo = (root: string) => fs.existsSync(undoFile(root));

function newPerson(db: Db, fid: number, root: string): number {
  let num = (db.prepare('SELECT COALESCE(MAX(num), 0) + 1 AS n FROM people WHERE folder_id = ?').get(fid) as { n: number }).n;
  while (fs.existsSync(path.join(root, `Person ${num}`))) num++;
  const dir = path.join(root, `Person ${num}`);
  fs.mkdirSync(dir);
  db.prepare('INSERT OR IGNORE INTO sort_dirs (folder_id, dir) VALUES (?, ?)').run(fid, dir);
  return Number(db.prepare('INSERT INTO people (folder_id, num, keep, dir) VALUES (?, ?, 1, ?)').run(fid, num, dir).lastInsertRowid);
}

type Out = MixApplyResult & { root: string; moves: { from: string; to: string }[]; files: string[]; emptied: string[] };
const blank = (root: string): Out => ({ root, moved: 0, people: 0, skipped: [], moves: [], files: [], emptied: [] });
async function step(db: Db, out: Out, from: number, imageIds: number[], to: number, exiftool: string | undefined, onProgress: (n: number) => void): Promise<void> {
  const r = await mergePerson(db, from, imageIds.map(imageId => ({ imageId, to })), exiftool, n => onProgress(n));
  out.moved += r.merged; out.people++;
  out.skipped.push(...r.skipped); out.moves.push(...r.moves); out.files.push(...r.files);
  if (r.removed && r.dir) out.emptied.push(r.dir);
}

/** Carries out what the user picked. */
export async function applyMixups(db: Db, fid: number, picks: MixPick[], exiftool?: string, onProgress?: (done: number, total: number) => void): Promise<Out> {
  const root = rootOf(db, fid), out = blank(root), steps: Step[] = [];
  const total = picks.reduce((n, p) => n + p.imageIds.length, 0);
  let before = 0;
  const has = db.prepare('SELECT id, num, dir FROM people WHERE id = ? AND folder_id = ?');
  fs.mkdirSync(path.dirname(undoFile(root)), { recursive: true });
  // Someone can go into a person who then goes on into another: follow.
  const went = new Map<number, number>();
  const now = (id: number) => { while (went.has(id)) id = went.get(id)!; return id; };
  for (const p of picks) {
    const from = now(p.personId), me = has.get(from, fid) as unknown as Row | undefined;
    const to = p.toId === null ? null : now(p.toId);
    if (!me || to === from || (to !== null && !has.get(to, fid))) continue;
    const target = to ?? newPerson(db, fid, root);
    steps.push({ from, was: { num: me.num, dir: me.dir }, to: target, imageIds: p.imageIds });
    fs.writeFileSync(undoFile(root), JSON.stringify({ app: 'PixHaven', version: 1, steps }));     // before anything moves
    await step(db, out, from, p.imageIds, target, exiftool, n => onProgress?.(before + n, total));
    if (!has.get(from, fid)) went.set(from, target);
    before += p.imageIds.length;
  }
  return out;
}

/** Puts back everything the last applyMixups moved. */
export async function undoMixups(db: Db, fid: number, exiftool?: string, onProgress?: (done: number, total: number) => void): Promise<Out> {
  const root = rootOf(db, fid), out = blank(root);
  const { steps } = JSON.parse(fs.readFileSync(undoFile(root), 'utf8')) as { steps: Step[] };
  const total = steps.reduce((n, s) => n + s.imageIds.length, 0);
  let before = 0;
  const again = new Map<number, number>();        // people that were emptied, made again (under another id when taken)
  const id = (x: number) => again.get(x) ?? x;
  for (const s of [...steps].reverse()) {
    if (!db.prepare('SELECT 1 FROM people WHERE id = ? AND folder_id = ?').get(id(s.to), fid)) continue;
    const there = db.prepare('SELECT num, dir FROM people WHERE id = ? AND folder_id = ?').get(id(s.from), fid) as { num: number; dir: string | null } | undefined;
    if (!there || (there.num !== s.was.num && there.dir !== s.was.dir)) {
      if (s.was.dir) { fs.mkdirSync(s.was.dir, { recursive: true }); db.prepare('INSERT OR IGNORE INTO sort_dirs (folder_id, dir) VALUES (?, ?)').run(fid, s.was.dir); }
      again.set(s.from, Number(db.prepare('INSERT INTO people (folder_id, num, keep, dir) VALUES (?, ?, 1, ?)').run(fid, s.was.num, s.was.dir).lastInsertRowid));
    }
    const mine = new Set((db.prepare('SELECT DISTINCT image_id AS i FROM faces WHERE person_id = ?').all(id(s.to)) as { i: number }[]).map(r => r.i));
    await step(db, out, id(s.to), s.imageIds.filter(i => mine.has(i)), id(s.from), exiftool, n => onProgress?.(before + n, total));
    before += s.imageIds.length;
  }
  fs.rmSync(undoFile(root), { force: true });
  return out;
}
