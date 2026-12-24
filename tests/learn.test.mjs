// 1.2.5 (PIX-20): people learned from folders the user sorted by hand; (PIX-14/15) the counts behind the people lists.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { load } from './helper.mjs';

const { openDb, folderId, embToBlob } = await load('db');
const { learnPeople, personFolders, folderPerson, markKnown } = await load('sorter/learn');
const { countKnown } = await load('faces/known');
const { readManifest, shownIn } = await load('sorter/people-manifest');
const { buildPlan } = await load('sorter/plan');
const { syncImages } = await load('faces/pipeline');
const { FACE_MODEL } = await load('faces/detect');

const D = 512, T = 0.36;
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff - 0.5; };
const unit = v => { const n = Math.hypot(...v); return Float32Array.from(v, x => x / n); };
const identity = () => unit(Array.from({ length: D }, rnd));
/** A photo of someone: their fingerprint with some noise (similarity about 0.7 between two photos). */
const look = (who, noise = 0.65) => { const n = identity(); return unit(Array.from(who, (x, i) => x + noise * n[i])); };

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'clearup-learn-'));
  const db = openDb(path.join(os.tmpdir(), `${path.basename(root)}.db`));
  const fid = folderId(db, root);
  const photo = (rel, faces) => {
    const file = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'x');
    const st = fs.statSync(file);
    const id = Number(db.prepare("INSERT INTO images (folder_id, path, size, mtime, status, faces) VALUES (?, ?, ?, ?, 'done', ?)").run(fid, file, st.size, Math.round(st.mtimeMs), faces.length).lastInsertRowid);
    for (const [emb, size = 100] of faces) db.prepare('INSERT INTO faces (image_id, usable, x, y, w, h, emb, model, quality) VALUES (?, 1, 0, 0, ?, ?, ?, ?, 1)').run(id, size, size, embToBlob(emb), FACE_MODEL);
    return file;
  };
  return { root, db, fid, photo };
}
const files = d => fs.readdirSync(d, { recursive: true }).filter(f => !f.startsWith('.clearup')).sort();

test('people are learned from their folders, group photos are linked, and no photo is touched', async () => {
  const { root, db, fid, photo } = setup();
  const ravi = identity(), meera = identity(), stranger = identity();
  for (let i = 0; i < 4; i++) photo(`Ravi/r${i}.jpg`, [[look(ravi)]]);
  const both = photo('Ravi/both.jpg', [[look(ravi), 80], [look(meera), 200]]);      // Meera's face is the bigger one
  photo('Ravi/Trip/r9.jpg', [[look(ravi)]]);
  for (let i = 0; i < 3; i++) photo(`Meera/m${i}.jpg`, [[look(meera)]]);
  photo('Meera/with someone.jpg', [[look(meera)], [look(stranger)]]);
  photo('Sunsets/s.jpg', []);
  photo('loose.jpg', [[look(ravi)]]);
  const before = files(root);
  const found = await personFolders(root);
  assert.deepEqual(found.dirs.map(d => [d.name, d.photos]), [['Meera', 4], ['Ravi', 6], ['Sunsets', 1]]);
  const r = learnPeople(db, fid, root, found.dirs.map(d => d.dir), T);
  assert.deepEqual(r.people, [{ name: 'Meera', photos: 4 }, { name: 'Ravi', photos: 6 }]);
  assert.deepEqual([r.noFaces, r.mixed, r.linked, r.others], [['Sunsets'], [], 1, 1]);
  assert.deepEqual(files(root), before, 'nothing moved');
  assert.deepEqual(shownIn(path.join(root, 'Meera')), [both], 'the group photo shows in Meera\'s folder too');
  assert.deepEqual(markKnown(db, fid, found.dirs).map(d => d.known), [true, true, false]);
  // A sort afterwards files the loose photo with Ravi and leaves the learned folders alone.
  const plan = buildPlan(db, fid, root, { minPhotos: 2, noFacesFolder: false });
  assert.deepEqual(plan.ops.filter(o => o.kind === 'move').map(o => path.relative(root, o.to)), [path.join('Ravi', 'loose.jpg')]);

  // Learning again: same people, nothing twice.
  const again = learnPeople(db, fid, root, found.dirs.map(d => d.dir), T);
  assert.equal(again.people.length, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM people WHERE dir IS NOT NULL').get().n, 2);
  assert.equal(Object.values(readManifest(root).folders).flat().length, 1);

  const [k] = countKnown(db, 2);
  assert.deepEqual([k.people, k.dirs, k.photos], [2, 2, 12]);
  assert.equal(k.faces, db.prepare('SELECT COUNT(*) AS n FROM faces WHERE person_id IS NOT NULL').get().n);
});

test('a folder where nobody stands out is left out; other looks of the only face in a photo still count', () => {
  const people = Array.from({ length: 8 }, identity);
  const mixed = people.map((p, i) => ({ id: i + 1, imageId: i + 1, emb: look(p), area: 1 }));
  assert.equal(folderPerson(mixed, T), null);
  const who = identity(), other = identity();
  const faces = [0, 1, 2, 3].map(i => ({ id: i + 1, imageId: i + 1, emb: look(who), area: 1 }));
  faces.push({ id: 9, imageId: 9, emb: look(who, 2.6), area: 1 });         // a filter or a turned head
  faces.push({ id: 10, imageId: 10, emb: look(other), area: 1 });          // somebody else, alone in the photo
  assert.deepEqual(folderPerson(faces, T).sort((a, b) => a - b), [1, 2, 3, 4, 9]);
});

test('one person folder chosen by itself: its main folder keeps its other photos', async () => {
  const { root, db, fid, photo } = setup();
  const ravi = identity();
  const mine = [0, 1, 2].map(i => photo(`Ravi/r${i}.jpg`, [[look(ravi)]]));
  photo('Other/x.jpg', [[identity()]]);
  const f = await personFolders(path.join(root, 'Ravi'));
  assert.equal(f.root, root);
  assert.deepEqual(f.dirs.map(d => d.name), ['Ravi']);
  const listed = mine.map(p => { const st = fs.statSync(p); return { path: p, size: st.size, mtime: Math.round(st.mtimeMs), cloud: false }; });
  assert.deepEqual(syncImages(db, fid, listed.slice(1), [], [path.join(root, 'Ravi')]), []);
  const left = db.prepare('SELECT path FROM images ORDER BY path').all().map(r => path.basename(r.path));
  assert.deepEqual(left, ['x.jpg', 'r1.jpg', 'r2.jpg'], 'only photos gone from Ravi\'s folder are forgotten');
});
