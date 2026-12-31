// End-to-end check of 1.2.7 in the built app: PIX-22 (Hide / Unhide renamed folders), PIX-23 (named people sent to
// People Portfolio through its backup folder) and PIX-24 (Check for mix-ups: find, move, undo). Photos are made here and
// their face data (made-up fingerprints) is written straight into the test's own face database.
// Run: npm run e2e:127. Screenshots + results.json land in e2e-output/127/.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
sharp.cache(false);

const OUT = process.env.CLEARUP_E2E_DIR, ROOT = path.join(OUT, 'Sorted'), BACKUP = path.join(OUT, 'People backup');
const results = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let seed = 11;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const unit = v => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s); return v.map(x => x / s); };
const identity = () => unit(Float32Array.from({ length: 512 }, gauss));
const blobOf = id => { const e = unit(Float32Array.from(id, x => x + gauss() * 0.035)); return new Uint8Array(e.buffer, e.byteOffset, e.byteLength); };

/** Asha (12 photos + 8 of a stranger), Ravi (10), Person 3 (3 photos of Ravi), Person 5 (9). */
export async function makeFolder(dbFile) {
  for (const d of [ROOT, BACKUP]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA busy_timeout = 5000;');
  const id = { asha: identity(), ravi: identity(), x: identity(), y: identity() }, color = { asha: '#c66', ravi: '#6a6', x: '#46c', y: '#ca4' };
  const fid = Number(db.prepare('INSERT INTO folders (path, created, last_scan) VALUES (?, ?, ?)').run(ROOT, Date.now(), Date.now()).lastInsertRowid);
  db.prepare("INSERT INTO sorts (folder_id, created, state, kind, summary) VALUES (?, ?, 'done', 'people', '{}')").run(fid, Date.now());
  const chips = path.join(OUT, 'chips'); fs.mkdirSync(chips, { recursive: true });
  let n = 0;
  for (const [name, num, list] of [['Asha', 1, { asha: 12, x: 8 }], ['Ravi', 2, { ravi: 10 }], ['Person 3', 3, { ravi: 3 }], ['Person 5', 5, { y: 9 }]]) {
    const dir = path.join(ROOT, name); fs.mkdirSync(dir);
    const pid = Number(db.prepare('INSERT INTO people (folder_id, num, keep, dir) VALUES (?, ?, 1, ?)').run(fid, num, dir).lastInsertRowid);
    db.prepare('INSERT INTO sort_dirs (folder_id, dir) VALUES (?, ?)').run(fid, dir);
    for (const [who, k] of Object.entries(list)) for (let i = 0; i < k; i++) {
      const file = path.join(dir, `${who}-${n++}.jpg`), chip = path.join(chips, `${who}.jpg`);
      await sharp({ create: { width: 320, height: 240, channels: 3, background: color[who] } }).composite([{ input: Buffer.from(`<svg width="320" height="240"><circle cx="${60 + i * 15}" cy="110" r="50" fill="#fff" opacity=".7"/></svg>`) }]).jpeg().toFile(file);
      if (!fs.existsSync(chip)) fs.copyFileSync(file, chip);
      const st = fs.statSync(file);
      const img = Number(db.prepare("INSERT INTO images (folder_id, path, size, mtime, status, faces) VALUES (?, ?, ?, ?, 'done', 1)").run(fid, file, st.size, Math.round(st.mtimeMs)).lastInsertRowid);
      db.prepare('INSERT INTO faces (image_id, x, y, w, h, score, sharpness, usable, emb, model, quality, person_id, chip) VALUES (?, 0, 0, 90, 90, 0.9, 50, 1, ?, 5, 0.9, ?, ?)').run(img, blobOf(id[who]), pid, chip);
    }
  }
  db.close();
  fs.writeFileSync(path.join(BACKUP, 'people-backup-2026-12-27_100000.json'), JSON.stringify({ app: 'people-portfolio', version: 1, exportedAt: '2026-12-27T10:00:00Z', labelGroups: [], labels: [], people: [{ id: 'p1', name: 'ravi', labelIds: [], socialLinks: [] }] }));
}

export default async function run(win, app) {
  const check = (name, pass, detail = '') => { results.push({ name, pass: !!pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'} ${name} ${detail}`); };
  const js = c => win.webContents.executeJavaScript(c, true);
  const until = async (f, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f().catch(() => false)) return true; await sleep(80); } return false; };
  const q = s => `document.querySelector(${JSON.stringify(s)})`;
  const byText = (t, scope = 'document') => `[...${scope}.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(t)}))`;
  const people = () => js(`[...document.querySelectorAll('[data-photos-person]')].map(e => e.dataset.photosPerson).sort().join()`);
  const shot = async n => { await sleep(350); await win.webContents.capturePage().then(i => fs.writeFileSync(path.join(OUT, `${n}.png`), i.toPNG())).catch(e => console.log('no screenshot', n, String(e))); };   // none while the screen is off
  const jpgs = d => fs.readdirSync(path.join(ROOT, d)).filter(f => f.endsWith('.jpg')).length;
  const tree = () => fs.readdirSync(ROOT).filter(d => !d.startsWith('.')).sort().map(d => `${d} ${jpgs(d)}`).join(', ');
  try {
    win.setSize(1320, 860);
    await js('window.clearup.photos.folders()');      // the app makes its face database
    await makeFolder(path.join(process.env.CLEARUP_USER_DATA, 'facedata', 'faces.db'));
    await js(`window.clearup.portfolio.setDir(${JSON.stringify(BACKUP)})`);
    await js('location.reload()').catch(() => {});
    await until(() => js(`!!${byText('Photos')} || !!${byText('Images')}`));
    await js(`(${byText('Images')} ?? ${byText('Photos')}).click()`);
    check('the sorted folder is listed', await until(() => js(`!!${q(`[data-known]`)}`)));
    await js(`${q('[data-known]')}.click()`);
    check('it opens on its people', await until(async () => (await people()) === 'Asha,Person 3,Person 5,Ravi'), await people());

    // ---- PIX-22 ----
    const btn = q('[data-testid=hide-renamed]');
    check('PIX-22 the button says Hide', (await js(`${btn}.textContent.trim()`)) === 'Hide');
    await shot('1-people');
    await js(`${btn}.click()`);
    check('PIX-22 Hide takes the renamed folders away and becomes Unhide', await until(async () => (await people()) === 'Person 3,Person 5') && (await js(`${btn}.textContent.trim()`)) === 'Unhide', await people());
    await shot('2-hidden');
    await js(`${byText('Folders')}.click()`);
    const names = () => js(`document.body.innerText`);
    check('PIX-22 also in the Folders view', await until(async () => { const t = await names(); return t.includes('Person 5') && !/\bAsha\b/.test(t); }));
    await js(`${byText('All folders')}.click()`); await until(() => js(`!!${q('[data-known]')}`));
    await js(`${q('[data-known]')}.click()`);
    check('PIX-22 it is remembered for this folder', await until(async () => (await people()) === 'Person 3,Person 5'));
    await js(`${btn}.click()`);
    check('PIX-22 Unhide brings them back', await until(async () => (await people()) === 'Asha,Person 3,Person 5,Ravi'));
    const r = await js(`(() => { const z = document.querySelector('.ph-push-zone'), b = z.querySelector('button').getBoundingClientRect(); return { x: Math.round(b.x + b.width - 6), y: Math.round(b.y + b.height / 2) }; })()`);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: r.x, y: r.y }); await sleep(250);
    const style = await js(`(() => { const b = document.querySelector('.ph-push'); return { lean: b.style.getPropertyValue('--px'), shine: getComputedStyle(b.querySelector('.ph-push-top'), '::after').animationName, up: getComputedStyle(b.querySelector('.ph-push-top')).transform }; })()`);
    check('PIX-22 magnetic, shine sweep and 3D push', parseFloat(style.lean) > 3 && style.shine === 'ph-push-shine' && style.up !== 'none', JSON.stringify(style));

    // ---- PIX-23 ----
    await js(`${q('[data-testid=portfolio-send-all]')}.click()`);
    const row = n => js(`${q(`[data-send-person="${n}"]`)}?.dataset.state`);
    check('PIX-23 a new person and one to link', await until(async () => (await row('Asha')) === 'new' && (await row('Ravi')) === 'link'), await js(`${q('[data-testid=portfolio-send-summary]')}?.textContent`));
    check('PIX-23 people without a name are not sent', (await js(`document.querySelectorAll('[data-send-person]').length`)) === 2);
    await shot('3-send');
    await js(`${byText('Send 2')}.click()`);
    const file = path.join(BACKUP, 'pixhaven-people.json');
    check('PIX-23 the list is in the backup folder', await until(async () => fs.existsSync(file)));
    const sent = JSON.parse(fs.readFileSync(file, 'utf8')).batches[0];
    check('PIX-23 with folders, photos and a cover', sent.people.length === 2 && sent.people.every(p => p.cover?.startsWith(`${p.folder}/`) && fs.existsSync(path.join(ROOT, p.cover))), JSON.stringify(sent.people));
    await js(`${q('[data-photos-person=Ravi]')}.click()`);
    check('PIX-23 a button on one person', await until(() => js(`!!${q('[data-testid=portfolio-send-one]')}`)));
    await js(`${q('[data-testid=portfolio-send-one]')}.click()`);
    check('PIX-23 only that person', await until(async () => (await js(`[...document.querySelectorAll('[data-send-person]')].map(e => e.dataset.sendPerson).join()`)) === 'Ravi'));
    await js(`${byText('Cancel')}.click()`);
    await js(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'People').click()`); await until(async () => (await people()).includes('Asha'));

    // ---- PIX-24 ----
    const before = tree();
    await js(`${q('[data-testid=mix-open]')}.click()`);
    check('PIX-24 finds the stranger in Asha and the split-off Ravi', await until(() => js(`document.querySelectorAll('[data-mix]').length === 2`), 30000), await js(`[...document.querySelectorAll('[data-mix]')].map(e => e.innerText.replace(/\\s+/g, ' ')).join(' | ')`));
    check('PIX-24 nothing is ticked, nothing has moved', (await js(`document.querySelectorAll('[data-mix] input:checked').length`)) === 0 && tree() === before);
    await shot('4-mixups');
    await js(`[...document.querySelectorAll('[data-mix] input')].forEach(i => i.click())`);
    await until(() => js(`!!${byText('Move 11')}`));
    await js(`${byText('Move 11')}.click()`);
    check('PIX-24 the photos move', await until(async () => tree() === 'Asha 12, Person 5 9, Person 6 8, Ravi 13', 40000), tree());
    check('PIX-24 nothing left to report', await until(() => js(`document.body.innerText.includes('No mix-ups found.')`), 30000));
    await until(() => js(`!!${byText('Undo last move')} && !${byText('Undo last move')}.disabled`));
    await js(`${byText('Undo last move')}.click()`);
    check('PIX-24 Undo puts everything back', await until(async () => tree() === before, 40000), tree());
    check('PIX-24 and the people too', await until(() => js(`document.querySelectorAll('[data-mix]').length === 2`), 30000));
    await js(`${byText('Not a mix-up')}.click()`);
    await js(`${byText('Close')}.click()`); await sleep(200);
    await js(`${q('[data-testid=mix-open]')}.click()`);
    check('PIX-24 "Not a mix-up" is remembered', await until(() => js(`document.querySelectorAll('[data-mix]').length === 1`), 30000));
  } catch (e) { check('e2e run', false, String(e?.stack ?? e)); await shot('error').catch(() => {}); }
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  app.exit(results.every(r => r.pass) ? 0 : 1);
}
