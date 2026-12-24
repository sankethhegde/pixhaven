// End-to-end check of 1.2.5 in the built app:
//   PIX-14/15 the people lists come at once from the last count, are counted again in the background, hidden folders stay hidden,
//   PIX-16 Up next draws only the rows in view: scrolling, the playing one in view, swipe, normal view and Theatre,
//   PIX-17 a .ts video with ADTS sound plays and seeks without being converted,
//   PIX-19 no Image Generator anywhere; its models are deleted, pictures made with it stay,
//   PIX-20 people learned from folders already sorted, with nothing moved.
// (PIX-21 is in e2e-dupes.mjs.) Run: npm run e2e:125. Screenshots + results.json land in e2e-output/125/.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { FFMPEG_DIR } from './make-media.mjs';

const OUT = process.env.CLEARUP_E2E_DIR, DATA = process.env.CLEARUP_USER_DATA;
const M = path.join(OUT, 'Clips'), P = path.join(OUT, 'My people');
const results = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const FACE_MODEL = Number(/FACE_MODEL = (\d+)/.exec(fs.readFileSync('src/main/faces/detect.ts', 'utf8'))[1]);

export default async function run(win, app) {
  const js = (code, gesture = true) => win.webContents.executeJavaScript(code, gesture);
  async function waitFor(f, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await sleep(100); } throw new Error(`Timed out: ${f.toString().slice(0, 140)}`); }
  const check = (name, pass, detail = '') => { results.push({ name, pass: !!pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'} ${name} ${detail}`); };
  const shot = async name => { win.webContents.invalidate(); await sleep(500); try { fs.writeFileSync(path.join(OUT, `${name}.png`), (await win.webContents.capturePage()).toPNG()); } catch { /* skipped */ } };
  const page = p => js(`window.__clearupPage('${p}')`).then(() => sleep(500));
  const text = () => js('document.body.innerText');
  const vid = `document.querySelector('video[data-testid=player-video]')`;
  const rows = () => js(`[...document.querySelectorAll('[data-up-next]')].map(e => e.dataset.upNext)`);
  const openIn = async (dir, name) => {
    await js(`window.__clearupLibrary(${JSON.stringify(dir)})`);
    await waitFor(() => js(`[...document.querySelectorAll('[role=option][data-path]')].some(e => e.dataset.path.endsWith(${JSON.stringify(name)}))`));
    await js(`[...document.querySelectorAll('[role=option][data-path]')].find(e => e.dataset.path.endsWith(${JSON.stringify(name)})).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  };
  const press = label => js(`[...document.querySelectorAll('[data-testid=watch-page] button')].find(b => b.innerText.trim() === ${JSON.stringify(label)}).click()`);

  try {
    while (!win.isVisible()) await sleep(100);
    win.setSize(1440, 900);
    win.webContents.setBackgroundThrottling(false);
    // What an older version left behind (removed 15 s after the start).
    for (const f of ['models/generator/lcm/unet.onnx', 'models/describe/florence/x.onnx', 'models/realesrgan-x4plus.bin']) { const p = path.join(DATA, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'x'); }
    fs.writeFileSync(path.join(DATA, 'generator-history.json'), '[]');
    fs.mkdirSync(path.join(OUT, 'Pictures'), { recursive: true });
    const made = path.join(OUT, 'Pictures', 'a red house.jpg');
    const sharp = (await import('sharp')).default;
    await sharp({ create: { width: 320, height: 200, channels: 3, background: '#a33' } }).jpeg().toFile(made);

    // ---- PIX-19 ----
    const nav = await js(`[...document.querySelectorAll('nav button')].map(b => b.innerText.trim())`);
    check('PIX-19 no Image Generator tab; the other tabs are there', !nav.includes('Image Generator') && ['Upscale', 'Video editor', 'Sort by person'].every(n => nav.includes(n)), nav.join(', '));
    await page('settings'); await sleep(500);
    check('PIX-19 nothing about it in Settings', !/image generator|describe a picture/i.test(await text()));
    await openIn(path.join(OUT, 'Pictures'), 'a red house.jpg'); await sleep(900);
    check('PIX-19 the picture viewer has Upscale, not "Get prompt" or "Make similar"', await js(`(() => { const b = [...document.querySelectorAll('button')].map(x => x.innerText.trim()); return b.includes('Upscale') && !b.includes('Get prompt') && !b.includes('Make similar'); })()`));
    await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);

    // ---- PIX-17 ----
    fs.rmSync(M, { recursive: true, force: true }); fs.mkdirSync(M, { recursive: true });
    const ff = path.join(FFMPEG_DIR, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
    const make = (out, secs, extra = []) => { const r = spawnSync(ff, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=320x180:rate=25:duration=${secs}`, '-f', 'lavfi', '-i', `sine=frequency=440:duration=${secs}`, '-c:v', 'libopenh264', '-b:v', '200k', '-g', '50', '-pix_fmt', 'yuv420p', '-c:a', 'aac', ...extra, out]); if (r.status) throw new Error(String(r.stderr)); };
    const tsDir = path.join(OUT, 'Ts'); fs.mkdirSync(tsDir, { recursive: true });
    make(path.join(tsDir, 'recording.ts'), 40);
    await openIn(tsDir, 'recording.ts');
    await waitFor(() => js(`(() => { const v = ${vid}; return !!v && v.currentTime > 0.5 && v.videoWidth > 0; })()`));
    const st = await js(`(() => { const v = ${vid}; return { w: v.videoWidth, sound: v.webkitAudioDecodedByteCount > 0, src: v.src.split('?')[0] }; })()`);
    check('PIX-17 a .ts video plays with picture and sound', st.w === 320 && st.sound, JSON.stringify(st));
    const info = await js(`window.clearup.player.open(${JSON.stringify(path.join(tsDir, 'recording.ts'))}, { hevc: true, av1: true, vp9: true, mkv: true }).then(i => { window.clearup.player.close(i.session); return i; })`);
    check('PIX-17 it is repackaged, not converted', info.mode === 'remux', info.reason);
    await js(`document.querySelector('[data-testid=player-seek]').focus()`);
    for (let i = 0; i < 4; i++) { await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`); await sleep(120); }
    await waitFor(() => js(`Number(document.querySelector('[data-testid=player-seek]').getAttribute('aria-valuenow')) > 15`));
    const clock = () => js(`Number(document.querySelector('[data-testid=player-seek]').getAttribute('aria-valuenow'))`);
    await sleep(1500);
    const c1 = await clock(); await sleep(3000); const c2 = await clock();
    const after = await js(`(() => { const v = ${vid}; return { paused: v.paused, at: v.currentTime, error: v.error?.message ?? null, rate: v.playbackRate, ready: v.readyState }; })()`);
    check('PIX-17 it goes on playing after a seek', !after.error && !after.paused && c2 - c1 >= 2 && after.rate === 1, `${c1} → ${c2} ${JSON.stringify(after)}`);

    // Switching to another video while a jump in a streamed one is under way: the new one plays (it stayed black).
    make(path.join(tsDir, 'short.mp4'), 12);
    await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await sleep(500);
    await openIn(tsDir, 'recording.ts');
    await waitFor(() => js(`(() => { const v = ${vid}; return !!v && v.currentTime > 0.3; })()`));
    await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`);
    await waitFor(() => js(`!/t=0(&|$)/.test(${vid}?.src ?? 't=0')`), 5000).catch(() => {});
    await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }))`);
    await waitFor(() => js(`document.querySelector('[data-testid=watch-title]').innerText === 'short.mp4'`)); await sleep(2500);
    const sw = await js(`(() => { const v = ${vid}; return { at: v.currentTime, shown: Number(document.querySelector('[data-testid=player-seek]').getAttribute('aria-valuenow')), rate: v.playbackRate, seen: getComputedStyle(v).opacity + getComputedStyle(v).visibility }; })()`);
    check('the next video plays when the last one was still jumping', sw.at > 0.5 && sw.at < 6 && Math.abs(sw.shown - sw.at) < 1.5 && sw.rate === 1, JSON.stringify(sw));

    // ---- PIX-16 ----
    make(path.join(M, 'Clip 001.mp4'), 20);
    for (let i = 2; i <= 300; i++) fs.copyFileSync(path.join(M, 'Clip 001.mp4'), path.join(M, `Clip ${String(i).padStart(3, '0')}.mp4`));
    await openIn(M, 'Clip 001.mp4');
    await waitFor(async () => (await rows()).includes('Clip 001.mp4')); await sleep(1200);
    const list = `document.querySelector('[data-testid=up-next-list]')`;
    let r = await rows();
    check('PIX-16 only the rows in view are drawn (of 300)', r.length > 5 && r.length < 40 && r[0] === 'Clip 001.mp4', `${r.length} drawn`);
    const inView = (name, box) => js(`(() => { const e = document.querySelector('[data-up-next="${name}"]'), b = ${box}.getBoundingClientRect(); if (!e) return false; const q = e.getBoundingClientRect(); return q.top >= b.top - 1 && q.bottom <= b.bottom + 1; })()`);
    await js(`${list}.scrollTop = ${list}.scrollHeight`); await sleep(500);
    r = await rows();
    check('PIX-16 scrolling to the end shows the last one', r.at(-1) === 'Clip 300.mp4' && r.length < 40 && await inView('Clip 300.mp4', list), `${r[0]} … ${r.at(-1)}`);
    await js(`${list}.scrollTop = ${list}.scrollHeight / 2`); await sleep(500);
    r = await rows();
    const gaps = await js(`(() => { const t = [...document.querySelectorAll('[data-row]')].map(e => e.getBoundingClientRect()); return t.slice(1).map((x, i) => Math.round(x.top - t[i].bottom)); })()`);
    check('PIX-16 rows follow each other evenly, none over another', gaps.every(g => g === gaps[0]) && gaps[0] >= 2, [...new Set(gaps)].join(','));
    const mid = r[Math.floor(r.length / 2)];
    await js(`document.querySelector('[data-up-next="${mid}"]').click()`); await sleep(1500);
    check('PIX-16 a click plays that one', (await js(`document.querySelector('[data-now-playing]')?.dataset.upNext`)) === mid, mid);
    await js(`${list}.scrollTop = 0`); await sleep(400);
    check('PIX-16 (scrolled away, the playing one is not drawn)', !(await rows()).includes(mid));
    await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }))`); await sleep(1500);
    const playing = await js(`document.querySelector('[data-testid=watch-title]').innerText`);
    check('PIX-16 the next video scrolls into view in Up next', playing !== mid && await inView(playing, list), playing);
    await js(`${vid}.pause()`);      // no thumbnails are made while a video plays (as before)
    await waitFor(() => js(`document.querySelectorAll('[data-up-next] img').length > 4`), 20000).catch(() => {});
    check('PIX-16 pictures are made for the rows in view', await js(`document.querySelectorAll('[data-up-next] img').length > 4`));
    await shot('up-next');
    // Swipe left on the playing one.
    const c = await js(`(() => { const q = document.querySelector('[data-up-next="${playing}"]').getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; })()`);
    const mouse = (type, x) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(c.y), button: 'left', clickCount: 1, modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [] });
    mouse('mouseDown', c.x); for (let i = 1; i <= 10; i++) { mouse('mouseMove', c.x - i * 12); await sleep(25); } mouse('mouseUp', c.x - 120); await sleep(500);
    check('PIX-16 swiping a row left still offers "Watched"', await js(`!!document.querySelector('[data-up-next="${playing}"]').closest('.ph-swipe').querySelector('[data-swipe-action]')`));
    await press('Theatre'); await sleep(1200);
    const pageBox = `document.querySelector('[data-testid=watch-scroll]')`;
    r = await rows();
    check('PIX-16 Theatre: few rows, the page at the video', r.length < 40 && (await js(`${pageBox}.scrollTop`)) < 5, `${r.length} drawn`);
    await js(`${pageBox}.scrollTop = ${pageBox}.scrollHeight`); await sleep(700);
    r = await rows();
    check('PIX-16 Theatre: scrolling the page reaches the last one', r.at(-1) === 'Clip 300.mp4' && r.length < 40 && await inView('Clip 300.mp4', pageBox), `${r[0]} … ${r.at(-1)}`);
    await shot('up-next-theatre');
    await press('Normal view'); await sleep(800);

    // ---- PIX-20: fingerprints are put in the face data, as if these photos were scanned before ----
    await js('window.clearup.photos.folders()');
    fs.rmSync(P, { recursive: true, force: true });
    const db = new DatabaseSync(path.join(DATA, 'facedata', 'faces.db'));
    db.exec('PRAGMA busy_timeout = 5000');
    let seed = 5; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff - 0.5; };
    const unit = v => { const n = Math.hypot(...v); return Float32Array.from(v, x => x / n); };
    const who = () => unit(Array.from({ length: 512 }, rnd)), look = w => { const n = who(); return unit(Array.from(w, (x, i) => x + 0.6 * n[i])); };
    const asha = who(), ravi = who();
    // From an earlier run of this check.
    for (const { id } of db.prepare('SELECT id FROM folders WHERE path = ?').all(P)) { db.prepare('DELETE FROM faces WHERE image_id IN (SELECT id FROM images WHERE folder_id = ?)').run(id); db.prepare('DELETE FROM images WHERE folder_id = ?').run(id); db.prepare('DELETE FROM folders WHERE id = ?').run(id); }
    const fid = Number(db.prepare('INSERT INTO folders (path) VALUES (?)').run(P).lastInsertRowid);
    const put = async (rel, faces) => {
      const f = path.join(P, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true });
      await sharp({ create: { width: 200 + faces.length, height: 150, channels: 3, background: `hsl(${Math.floor((rnd() + 0.5) * 360)},60%,50%)` } }).jpeg().toFile(f);
      const s = fs.statSync(f);
      const id = Number(db.prepare("INSERT INTO images (folder_id, path, size, mtime, status, faces) VALUES (?, ?, ?, ?, 'done', ?)").run(fid, f, s.size, Math.round(s.mtimeMs), faces.length).lastInsertRowid);
      for (const e of faces) db.prepare('INSERT INTO faces (image_id, usable, x, y, w, h, emb, model, quality, sharpness) VALUES (?, 1, 0, 0, 90, 90, ?, ?, 1, 50)').run(id, new Uint8Array(e.buffer), FACE_MODEL);
      return f;
    };
    for (let i = 0; i < 4; i++) { await put(`Asha/a${i}.jpg`, [look(asha)]); await put(`Ravi/r${i}.jpg`, [look(ravi)]); }
    const both = await put('Asha/together.jpg', [look(asha), look(ravi)]);
    await put('Sunsets/s.jpg', []);
    db.close();
    const tree = () => fs.readdirSync(P, { recursive: true, withFileTypes: true }).filter(e => e.isFile() && /\.jpg$/.test(e.name)).map(e => { const f = path.join(e.parentPath, e.name), s = fs.statSync(f); return `${f}|${s.size}|${s.mtimeMs}`; }).sort().join('\n');
    const before = tree();
    await js(`window.__clearupSort(${JSON.stringify(P)})`); await sleep(1000);
    await js(`document.querySelector('[data-testid=learn-find]').click()`);
    await waitFor(() => js(`document.querySelectorAll('[data-learn-dir]').length === 3`));
    check('PIX-20 the folders are listed with their photos', /Asha\s*5 photos/.test((await js(`document.querySelector('[data-testid=learn-list]').innerText`))), (await js(`document.querySelector('[data-testid=learn-list]').innerText`)).replace(/\s+/g, ' ').slice(0, 160));
    await shot('learn');
    await js(`document.querySelector('[data-learn-dir=Sunsets] input').click()`); await sleep(200);
    await js(`document.querySelector('[data-testid=learn-start]').click()`);
    await waitFor(() => js(`!!document.querySelector('[data-testid=learned]')`), 60000);
    const said = await js(`document.querySelector('[data-testid=learned]').innerText`);
    check('PIX-20 it says who was learned, and the linked photo', /Learned 2 people/.test(said) && /1 photo is linked to someone else/.test(said), said.replace(/\n/g, ' '));
    check('PIX-20 the people carry the folder names', /Asha/.test(await text()) && /Ravi/.test(await text()));
    await shot('learned');
    check('PIX-20 no photo moved or changed', tree() === before);
    const inRavi = await js(`window.clearup.lib.list(${JSON.stringify(path.join(P, 'Ravi'))}).then(l => l.entries.map(e => e.path))`);
    check('PIX-20 the group photo shows in Ravi\'s folder too, from Asha\'s', inRavi.some(p => p.toLowerCase() === both.toLowerCase()), `${inRavi.length} photos`);

    // ---- PIX-15 ----
    await page('photos'); await sleep(1500);
    check('PIX-15 the learned folder is in the Photos list', await js(`[...document.querySelectorAll('[data-known]')].some(e => e.dataset.known.endsWith('My people'))`));
    check('PIX-15 the list is kept for the next start', fs.existsSync(path.join(DATA, 'facedata', 'known.json')) && fs.readFileSync(path.join(DATA, 'facedata', 'known.json'), 'utf8').includes('My people'));
    const ms = await js(`(async () => { const t = performance.now(); await window.clearup.photos.folders(); return performance.now() - t; })()`);
    check('PIX-15 asked again, it answers at once', ms < 150, `${Math.round(ms)} ms`);
    // Changed by something else: the page follows by itself.
    const d2 = new DatabaseSync(path.join(DATA, 'facedata', 'faces.db')); d2.exec('PRAGMA busy_timeout = 5000');
    d2.prepare("INSERT INTO images (folder_id, path, status) VALUES (?, 'C:/x/extra.jpg', 'done')").run(fid); d2.close();
    await page('home'); await page('photos');
    const shown = await waitFor(() => js(`[...document.querySelectorAll('[data-known]')].some(e => e.dataset.known.endsWith('My people') && e.innerText.includes('11 photos'))`), 8000).catch(() => false);
    check('PIX-15 the list on screen updates after the count in the background', shown);
    {
      await js(`window.clearup.privacy.setPassword(null, 'test-1234')`);
      await js(`window.clearup.privacy.hide([{ path: ${JSON.stringify(P)}, folder: true }], true)`); await js('window.clearup.privacy.lock()').catch(() => {});
      await sleep(300);
      check('PIX-15 a hidden folder is not in the list', !(await js('window.clearup.photos.folders()')).some(k => k.path === P));
    }

    // ---- PIX-19, 15 s after the start ----
    await waitFor(() => !fs.existsSync(path.join(DATA, 'models', 'generator')), 20000).catch(() => {});
    check('PIX-19 its models and history are deleted; other models and the pictures stay', !['models/generator', 'models/describe', 'generator-history.json'].some(f => fs.existsSync(path.join(DATA, f))) && fs.existsSync(path.join(DATA, 'models', 'realesrgan-x4plus.bin')) && fs.existsSync(made));
  } catch (e) { check('e2e run', false, String(e?.stack ?? e)); await shot('error'); }
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  app.exit(0);
}
