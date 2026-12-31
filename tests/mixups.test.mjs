// 1.2.7: PIX-24 (look-alikes no longer chained into one person; a few photos from the side join their person; "Check for
// mix-ups" finds, moves and undoes) and PIX-23 (named person folders sent to People Portfolio).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { load } from './helper.mjs';

const { openDb, folderId, embToBlob } = await load('db');
const { FACE_MODEL } = await load('faces/detect');
const { cluster, alike } = await load('faces/cluster');
const { findMixups, applyMixups, undoMixups, dismiss, canUndo } = await load('sorter/mixups');
const { states, send, waiting, SEND_FILE } = await load('portfolio-send');
const portfolio = await load('portfolio-service');
const { countVideos, writeCounts, VIDEOS_FILE } = await load('portfolio-videos');

let seed = 5;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const unit = v => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s); return v.map(x => x / s); };
const identity = () => unit(Float32Array.from({ length: 512 }, gauss));
const mix = (a, b, t) => unit(Float32Array.from(a, (x, i) => x * (1 - t) + b[i] * t));
const faceOf = (id, noise = 0.035) => unit(Float32Array.from(id, x => x + gauss() * noise));
const sums = list => { const sum = new Float32Array(512); for (const e of list) for (let i = 0; i < 512; i++) sum[i] += e[i]; return { sum, n: list.length }; };

test('PIX-24: two groups are compared as wholes: the same person about 1, strangers about 0, a few faces not at all', () => {
  const a = identity(), b = identity(), many = id => sums(Array.from({ length: 40 }, () => faceOf(id)));
  assert.ok(alike(many(a), many(a)) > 0.95);
  assert.ok(Math.abs(alike(many(a), many(b))) < 0.15);
  assert.equal(alike(sums([faceOf(a)]), many(a)), null);
});

test('PIX-24: two people with a few in-between photos stay two people', () => {
  const a = identity(), b = identity();
  let id = 0;
  const face = e => ({ id: ++id, imageId: id, emb: e, quality: 0.9 });
  const faces = [];
  for (let i = 0; i < 60; i++) faces.push(face(faceOf(a, 0.02)), face(faceOf(b, 0.02)));
  for (let i = 1; i < 12; i++) faces.push(face(faceOf(mix(a, b, i / 12), 0.02)));        // look like both
  const big = cluster(faces, 0.34).groups.filter(g => g.faceIds.length >= 50);
  assert.equal(big.length, 2);
});

test('PIX-24: a few photos from the side join their person when nobody else is close; two people in one photo never', () => {
  const a = identity(), b = identity(), other = identity();
  const run = shared => {
    let id = 0;
    const face = (e, im) => ({ id: ++id, imageId: im ?? id, emb: e, quality: 0.9 });
    // Two people from the front; three photos of the first from the side: a little below the threshold (0.33).
    const faces = [];
    for (let i = 0; i < 30; i++) faces.push(face(faceOf(a, 0.02)));
    for (let i = 0; i < 30; i++) faces.push(face(faceOf(b, 0.02)));
    const side = [0, 1, 2].map(i => face(faceOf(mix(a, other, 0.696), 0.02), shared && i === 0 ? 1 : undefined));
    const g = cluster([...faces, ...side], 0.34).groups.find(x => x.faceIds.includes(2));
    return side.filter(s => g.faceIds.includes(s.id)).length;
  };
  assert.equal(run(false), 3);
  assert.equal(run(true), 0, 'one of them is in a photo with that person: they are someone else');
});

/** A sorted folder: Asha (14 photos, 7 of them really someone else), Ravi (12, named), Person 3 (3 photos of Ravi),
 *  and Mina/Person 5, a stranger's folder that is fine. */
async function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pixhaven-mix-'));
  const db = openDb(`${root}.db`);
  const fid = folderId(db, root);
  const id = { asha: identity(), ravi: identity(), x: identity(), y: identity() };
  const P = {};
  const face = db.prepare('INSERT INTO faces (image_id, x, y, w, h, score, sharpness, usable, emb, model, quality, person_id) VALUES (?, 0, 0, 90, 90, 0.9, 50, 1, ?, ?, 0.9, ?)');
  const pic = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#48a' } }).jpeg().toBuffer();
  let n = 0;
  for (const [name, num, list] of [['Asha', 1, { asha: 14, x: 9 }], ['Ravi', 2, { ravi: 12 }], ['Person 3', 3, { ravi: 3 }], ['Person 5', 5, { y: 11 }]]) {
    const dir = path.join(root, name); fs.mkdirSync(dir);
    const pid = Number(db.prepare('INSERT INTO people (folder_id, num, keep, dir) VALUES (?, ?, 1, ?)').run(fid, num, dir).lastInsertRowid);
    db.prepare('INSERT INTO sort_dirs (folder_id, dir) VALUES (?, ?)').run(fid, dir);
    P[name] = { pid, dir };
    for (const [who, k] of Object.entries(list)) for (let i = 0; i < k; i++) {
      const file = path.join(dir, `${who}-${n++}.jpg`); fs.writeFileSync(file, pic);
      const img = Number(db.prepare("INSERT INTO images (folder_id, path, size, mtime, status, faces) VALUES (?, ?, ?, 0, 'done', 1)").run(fid, file, pic.length).lastInsertRowid);
      face.run(img, embToBlob(faceOf(id[who])), FACE_MODEL, pid);
    }
  }
  const files = () => fs.readdirSync(root).filter(d => !d.startsWith('.')).sort().map(d => `${d}: ${fs.readdirSync(path.join(root, d)).sort().join(' ')}`);
  return { root, db, fid, P, files };
}

test('PIX-24: the check finds the stranger in a folder and the split-off person; picked ones move, undo puts all back', async () => {
  const s = await setup();
  const list = findMixups(s.db, s.fid, 0.34);
  assert.deepEqual(list.map(f => [f.kind, f.label, f.toLabel, f.imageIds.length]), [['split', 'Asha', null, 9], ['same', 'Person 3', 'Ravi', 3]]);
  const before = s.files();
  const r = await applyMixups(s.db, s.fid, list.map(f => ({ personId: f.personId, toId: f.toId, imageIds: f.imageIds })));
  for (const d of r.emptied) fs.rmdirSync(d);
  assert.deepEqual([r.moved, r.skipped.length, r.emptied.length], [12, 0, 1]);
  assert.deepEqual(s.files().map(l => [l.split(':')[0], l.split(' ').filter(w => w.endsWith('.jpg')).length]), [['Asha', 14], ['Person 5', 11], ['Person 6', 9], ['Ravi', 15]]);
  assert.ok(fs.readdirSync(path.join(s.root, 'Person 6')).every(f => f.startsWith('x-')));
  assert.equal(findMixups(s.db, s.fid, 0.34).length, 0, 'nothing left to report');
  assert.ok(canUndo(s.root));
  const u = await undoMixups(s.db, s.fid);
  for (const d of u.emptied) fs.rmdirSync(d);
  assert.deepEqual(s.files(), before);
  assert.ok(!canUndo(s.root));
  assert.equal(findMixups(s.db, s.fid, 0.34).length, 2, 'the face data is back as well');
  s.db.close();
});

test('PIX-24: "Not a mix-up" is remembered, and two people with names are never called the same person', async () => {
  const s = await setup();
  for (const f of findMixups(s.db, s.fid, 0.34)) dismiss(s.db, f.key);
  assert.equal(findMixups(s.db, s.fid, 0.34).length, 0);
  const to = path.join(s.root, 'Ravi K'); fs.renameSync(s.P['Person 3'].dir, to);
  s.db.exec('DELETE FROM mix_ok');
  s.db.prepare('UPDATE people SET dir = ? WHERE id = ?').run(to, s.P['Person 3'].pid);
  assert.deepEqual(findMixups(s.db, s.fid, 0.34).map(f => f.kind), ['split']);
  s.db.close();
});

test('PIX-23: who is new, who gets the folder linked, and the list for People Portfolio (sent again: replaced)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixhaven-send-')), root = path.join(dir, 'Sorted');
  for (const n of ['Asha', 'Ravi', 'Mom', 'Dad', 'Twin']) fs.mkdirSync(path.join(root, n), { recursive: true });
  const person = (id, name, folder) => ({ id, name, folder, labelIds: [], socialLinks: [] });
  const backup = people => fs.writeFileSync(path.join(dir, 'people-backup-1.json'), JSON.stringify({ app: 'people-portfolio', version: 1, exportedAt: '', labels: [], people }));
  backup([person('1', ' asha '), person('2', 'Mom', { source: 'local', folderId: 'f1/Mom', name: 'Mom' }), person('3', 'Dad', { source: 'gdrive', folderId: 'g', name: 'Dad pics' }), person('4', 'Twin'), person('5', 'twin')]);
  const f = ['Asha', 'Ravi', 'Mom', 'Dad', 'Twin'].map((name, id) => ({ id, name, dir: path.join(root, name), photos: 3 }));
  assert.deepEqual(states(dir, f).map(p => p.state), ['link', 'new', 'linked', 'other', 'twice']);
  send(dir, root, [{ ...f[0], cover: path.join(root, 'Asha', 'a.jpg') }, { ...f[1], cover: null }]);
  send(dir, root, [{ ...f[1], photos: 9, cover: null }]);
  assert.equal(waiting(dir), 2);
  const file = JSON.parse(fs.readFileSync(path.join(dir, SEND_FILE), 'utf8'));
  assert.deepEqual(file.batches[0].people, [{ name: 'Asha', folder: 'Asha', photos: 3, cover: 'Asha/a.jpg' }, { name: 'Ravi', folder: 'Ravi', photos: 9, cover: null }]);
  // Once added there, its photo folder is matched to the sorted folder by itself.
  portfolio._test.reset();
  backup([person('1', 'Asha', { source: 'local', folderId: 'new/Asha', name: 'Asha' }), person('6', 'Ravi', { source: 'local', folderId: 'new/Ravi', name: 'Ravi' })]);
  assert.deepEqual(portfolio.matchSent({ dir, folders: {}, sent: [path.join(dir, 'elsewhere'), root] }), { new: root });
  assert.equal(portfolio.matchSent({ dir, folders: { new: root }, sent: [root] }), null);
});

test('PIX-26: one folder in detail: also single photos and pairs of another person; others and other folders left out', async () => {
  const s = await setup();
  // Two of Ravi's photos in Asha's folder: too few for the check of the whole folder.
  const ids = s.db.prepare('SELECT id, image_id FROM faces WHERE person_id = ? ORDER BY id LIMIT 2').all(s.P.Ravi.pid);
  for (const f of ids) {
    s.db.prepare('UPDATE faces SET person_id = ? WHERE id = ?').run(s.P.Asha.pid, f.id);
    const from = s.db.prepare('SELECT path FROM images WHERE id = ?').get(f.image_id).path, to = path.join(s.P.Asha.dir, path.basename(from));
    fs.renameSync(from, to); s.db.prepare('UPDATE images SET path = ? WHERE id = ?').run(to, f.image_id);
  }
  const brief = only => findMixups(s.db, s.fid, 0.34, undefined, only).map(f => [f.kind, f.label, f.toLabel, f.imageIds.length]);
  assert.deepEqual(brief(null), [['split', 'Asha', null, 9], ['same', 'Person 3', 'Ravi', 3]], 'the whole folder: as before');
  assert.deepEqual(brief(s.P.Asha.pid), [['split', 'Asha', null, 9], ['split', 'Asha', 'Ravi', 2]]);
  assert.deepEqual(brief(s.P.Ravi.pid), [['same', 'Person 3', 'Ravi', 3]], 'who looks like this person');
  assert.deepEqual(brief(s.P['Person 3'].pid), [['same', 'Person 3', 'Ravi', 3]]);
  assert.deepEqual(brief(s.P['Person 5'].pid), []);
  const f = findMixups(s.db, s.fid, 0.34, undefined, s.P.Asha.pid)[1];
  const r = await applyMixups(s.db, s.fid, [{ personId: f.personId, toId: f.toId, imageIds: f.imageIds }]);
  assert.equal(r.moved, 2);
  assert.equal(fs.readdirSync(s.P.Ravi.dir).length, 12);
  assert.deepEqual(brief(s.P.Asha.pid), [['split', 'Asha', null, 9]]);
  assert.deepEqual(brief(999999), [], 'someone who is gone');
  s.db.close();
});

test('PIX-25: videos per person of People Portfolio: by label, copies once, no photos, nothing hidden, written only on a change', () => {
  const files = [
    { label: 'asha', path: 'D:\\v\\1.mp4', fingerprint: 'a' }, { label: 'Asha', path: 'E:\\copy of 1.mp4', fingerprint: 'a' }, { label: 'asha', path: 'D:\\v\\2.mkv', fingerprint: 'b' },
    { label: 'asha', path: 'D:\\v\\p.jpg', fingerprint: 'c' }, { label: 'Asha', path: 'D:\\hidden\\3.mp4', fingerprint: 'd' },
    { label: 'Mom', path: 'D:\\hidden\\3.mp4', fingerprint: 'd' }, { label: 'Holiday', path: 'D:\\v\\1.mp4', fingerprint: 'a' },
  ];
  const hidden = p => p.startsWith('D:\\hidden');
  assert.deepEqual(countVideos(['Asha ', 'Mom', 'Ravi'], files, hidden), [{ name: 'Asha', videos: 2 }]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixhaven-count-'));
  assert.equal(writeCounts(dir, () => files, () => hidden), null, 'no People Portfolio backup there: nothing written');
  assert.deepEqual(fs.readdirSync(dir), []);
  fs.writeFileSync(path.join(dir, 'people-backup-1.json'), JSON.stringify({ app: 'people-portfolio', version: 1, exportedAt: '', labels: [], people: [{ id: '1', name: 'Asha', labelIds: [], socialLinks: [] }] }));
  assert.equal(writeCounts(dir, () => files, () => hidden), 1);
  assert.equal(writeCounts(dir, () => files, () => hidden), null, 'the same: not written again');
  assert.equal(writeCounts(dir, () => files.slice(3), () => null), 1, 'fewer now: written');
  const text = fs.readFileSync(path.join(dir, VIDEOS_FILE), 'utf8');
  assert.deepEqual(JSON.parse(text).people, [{ name: 'Asha', videos: 1 }]);
  assert.ok(!/Holiday|Mom|mp4/.test(text), 'no other labels, no file names');
  assert.equal(writeCounts(null, () => files, () => null), null);
});
