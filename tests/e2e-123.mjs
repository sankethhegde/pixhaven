// End-to-end check of 1.2.3 (Jira PIX-7…PIX-9) in the built app:
//   PIX-7 People Portfolio's marked photos under the person's card, opened large, stepped through, closed,
//   PIX-8 why a video will not play: a file that is gone, an incomplete file, one that stops before its end (no jump
//         to the next video), and Repair a copy (plays the repaired copy),
//   PIX-9 Clear view: on by itself for 360p (played directly and as a stream), off for 720p, the button and C key.
// Run: npm run e2e:123. Screenshots + results.json land in e2e-output/123/.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { FFMPEG_DIR } from './make-media.mjs';

const OUT = process.env.CLEARUP_E2E_DIR;
const M = path.join(OUT, 'Media');
const PP = path.join(OUT, 'PortfolioBackups');
const WIN = process.platform === 'win32';
const results = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));

export default async function run(win, app) {
  const js = (code, gesture = false) => win.webContents.executeJavaScript(code, gesture);
  const text = () => js('document.body.innerText');
  async function waitFor(t, ms = 30000) {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (typeof t === 'function' ? await t() : (await text()).includes(t)) return true; await sleep(200); }
    throw new Error(`Timed out waiting for ${typeof t === 'function' ? t.toString().slice(0, 100) : `"${t}"`}`);
  }
  const soft = p => p.then(() => true, () => false);
  const nav = label => js(`[...document.querySelectorAll('nav button')].find(b => b.innerText.trim() === ${JSON.stringify(label)})?.click()`).then(() => sleep(700));
  const check = (name, pass, detail = '') => { results.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'} ${name} ${detail}`); };
  async function shot(name) {
    win.webContents.invalidate();
    await sleep(700);
    try { fs.writeFileSync(path.join(OUT, `${name}.png`), (await win.webContents.capturePage()).toPNG()); } catch (e) { console.log(`screenshot ${name} skipped: ${e.message}`); }
  }
  const setSettings = patch => js(`window.clearup.setSettings(${JSON.stringify(patch)}).then(s => { window.dispatchEvent(new CustomEvent('pixhaven:settings', { detail: s })); return s; })`);
  const ref = p => { const st = fs.statSync(p); return { path: p, size: st.size, mtime: st.mtimeMs }; };
  const videosPage = `document.querySelector('[data-testid=videos-page]')`;
  const vid = `document.querySelector('video[data-testid=player-video]')`;
  const open = name => js(`[...${videosPage}.querySelectorAll('[role=option][data-path]')].find(e => e.dataset.path.endsWith(${JSON.stringify(name)})).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  const playing = () => waitFor(async () => js(`(() => { const v = ${vid}; return !!v && !v.paused && v.currentTime > 0.3; })()`), 20000);
  const drawn = () => js(`Number(document.querySelector('[data-testid=clear-view]')?.dataset.drawn ?? -1)`);
  const clearBtn = () => js(`document.querySelector('[data-testid=clear-button]')?.getAttribute('aria-pressed') ?? null`);
  const nameNow = () => js(`document.querySelector('[data-testid=player-name]')?.innerText ?? ''`);
  const problem = () => js(`(() => { const c = document.querySelector('[data-testid=play-problem]'); return c ? { kind: c.dataset.kind, title: c.querySelector('[data-testid=play-problem-title]').innerText, text: c.innerText, fixes: [...c.querySelectorAll('[data-fix]')].map(b => b.dataset.fix) } : null; })()`);

  try {
    while (!win.isVisible()) await sleep(100);
    win.focus();
    win.setSize(1440, 900);
    win.webContents.setBackgroundThrottling(false);
    for (const d of [M, PP]) for (let i = 0; ; i++) { try { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); break; } catch (e) { if (i > 20) throw e; await sleep(500); } }
    const sharp = (await import('sharp')).default;
    fs.mkdirSync(path.join(M, 'Portfolio Pics', 'Alice'), { recursive: true });
    for (const [n, c] of [['cover', '#e08a6b'], ['m1', '#3a7bd5'], ['m2', '#7bd53a'], ['other', '#999']]) await sharp({ create: { width: 300, height: 400, channels: 3, background: c } }).jpeg().toFile(path.join(M, 'Portfolio Pics', 'Alice', `${n}.jpg`));
    const ff = path.join(FFMPEG_DIR, WIN ? 'ffmpeg.exe' : 'ffmpeg');
    const make = (name, args) => { const r = spawnSync(ff, ['-v', 'error', ...args, '-y', path.join(M, name)]); if (r.status) throw new Error(`${name}: ${r.stderr}`); };
    // 360p H.264 (played directly), 360p MPEG-4 (a stream), 720p MPEG-4.
    make('low direct.mp4', ['-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=20', '-c:v', 'libopenh264', '-b:v', '600k', '-pix_fmt', 'yuv420p', '-movflags', '+faststart']);
    make('low stream.mp4', ['-f', 'lavfi', '-i', 'testsrc=size=480x270:rate=25:duration=20', '-c:v', 'mpeg4', '-q:v', '8']);
    make('hd clip.mp4', ['-f', 'lavfi', '-i', 'smptebars=size=1280x720:rate=25:duration=20', '-c:v', 'mpeg4', '-q:v', '5']);
    // Incomplete MP4: the index (moov) is written at the end, and the end is cut off.
    make('cut short.mp4', ['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25:duration=20', '-c:v', 'mpeg4', '-q:v', '5']);
    // Stops before its end: Matroska says 20 s at the start; only the first part is there.
    make('stops early.mkv', ['-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=20', '-c:v', 'mpeg4', '-q:v', '4', '-g', '25']);
    make('gone.mp4', ['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25:duration=5', '-c:v', 'mpeg4']);
    make('after.mp4', ['-f', 'lavfi', '-i', 'rgbtestsrc=size=640x360:rate=25:duration=5', '-c:v', 'mpeg4']);
    const cut = (name, keep) => { const p = path.join(M, name); const b = fs.readFileSync(p); fs.writeFileSync(p, b.subarray(0, Math.floor(b.length * keep))); };
    cut('cut short.mp4', 0.6);
    cut('stops early.mkv', 0.3);

    for (const w of await js('window.clearup.watch.list()')) await js(`window.clearup.watch.remove(${JSON.stringify(w.path)})`);
    await setSettings({ look: 'lumen', theme: 'dark', portfolio: { dir: null, folders: {} } });
    await waitFor('Your library at a glance');
    await js(`window.clearup.watch.add(${JSON.stringify(M)})`);
    await waitFor(async () => (await js('window.clearup.watch.list()')).every(w => w.state === 'ready'), 30000);
    await sleep(1500);
    const video = n => path.join(M, n);
    for (let i = 0; i < 10; i++) {
      await js(`window.clearup.tags.addLabel(${JSON.stringify([ref(video('hd clip.mp4'))])}, 'Alice', null)`);
      const q = await js(`window.clearup.tags.query({ labels: [], mode: 'all', minStars: 0 }, '')`);
      if (q.some(m => m.path.toLowerCase().endsWith('hd clip.mp4') && m.labels.length)) break;
      await sleep(1000);
    }
    for (const n of ['low direct.mp4', 'low stream.mp4', 'hd clip.mp4', 'stops early.mkv', 'after.mp4']) await js(`window.clearup.player.position(${JSON.stringify(video(n))}, 0, 20)`);

    // ================= PIX-7: marked photos =================
    const backup = {
      app: 'people-portfolio', version: 1, exportedAt: '2026-12-20T09:00:00.000Z', labelGroups: [], labels: [],
      people: [{
        id: 'p1', name: 'Alice', photo: { source: 'local', ref: 'fld1/Alice/cover.jpg' }, folder: { source: 'local', folderId: 'fld1', name: 'Portfolio Pics' },
        photos: [{ source: 'local', ref: 'fld1/Alice/other.jpg' }],
        marked: [{ source: 'local', ref: 'fld1/Alice/m1.jpg' }, { source: 'gdrive', ref: 'driveid' }, { source: 'local', ref: 'fld1/Alice/m2.jpg' }, { source: 'local', ref: 'fld1/Alice/missing.jpg' }],
        labelIds: [], socialLinks: [], bio: 'Test person.', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
      }],
    };
    fs.writeFileSync(path.join(PP, 'people-backup-2026-12-20.json'), JSON.stringify(backup));
    await js(`window.clearup.portfolio.setDir(${JSON.stringify(PP)})`);
    await js(`window.clearup.portfolio.setFolder('fld1', ${JSON.stringify(path.join(M, 'Portfolio Pics'))})`);
    const m = await js(`window.clearup.portfolio.match(['Alice'])`);
    const names = (m[0]?.marked ?? []).map(u => decodeURIComponent(u).split(/[\\/]/).pop());
    check('PIX-7 the backup\'s marked photos are read, in order (Google Drive and missing ones left out)', names.join(',') === 'm1.jpg,m2.jpg', names.join(','));

    await nav('Videos');
    await waitFor(async () => (await js(`${videosPage}?.querySelectorAll('[role=option][data-path]').length ?? 0`)) >= 6, 30000);
    await open('hd clip.mp4');
    await playing();
    await waitFor(async () => js(`document.querySelectorAll('[data-testid=portfolio-marked] img').length === 2 && [...document.querySelectorAll('[data-testid=portfolio-marked] img')].every(i => i.complete && i.naturalWidth > 0)`), 10000);
    check('PIX-7 the marked photos show under Alice\'s card', true, await js(`document.querySelector('[data-testid=portfolio-marked]').innerText.split('\\n')[0]`));
    await js(`${vid}.pause()`);
    await js(`document.querySelector('[data-testid=portfolio-marked]').scrollIntoView({ block: 'center' })`);
    await shot('pix7-marked');
    await js(`document.querySelectorAll('[data-marked-photo]')[0].click()`);
    await sleep(400);
    const v1 = await js(`document.querySelector('[data-testid=portfolio-marked-viewer]')?.innerText ?? ''`);
    await shot('pix7-viewer');
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Right' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Right' });
    await sleep(300);
    const v2 = await js(`document.querySelector('[data-testid=portfolio-marked-viewer]')?.innerText ?? ''`);
    const t0 = await js(`${vid}.currentTime`);
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await sleep(300);
    const closed = !(await js(`!!document.querySelector('[data-testid=portfolio-marked-viewer]')`));
    check('PIX-7 click opens it large; → steps to the next (not the video); Esc closes, still on the watch page',
      v1.includes('1 of 2') && v2.includes('2 of 2') && closed && Math.abs((await js(`${vid}.currentTime`)) - t0) < 1 && (await nameNow()).includes('hd clip'), `${v1.replace(/\s+/g, ' ')} → ${v2.replace(/\s+/g, ' ')}, closed ${closed}`);

    // ================= PIX-9: Clear view =================
    check('PIX-9 720p: Clear view stays off by itself', (await clearBtn()) === 'false' && (await drawn()) === -1, `button ${await clearBtn()}`);
    await js(`${vid}.play()`);
    await js(`document.querySelector('[data-testid=clear-button]').click()`);
    await sleep(1500);
    check('PIX-9 the button turns it on for a 720p stream, and it draws (picture readable from WebGL)', (await clearBtn()) === 'true' && (await drawn()) > 3, `drawn ${await drawn()}`);
    for (const [name, how] of [['low direct.mp4', 'played directly'], ['low stream.mp4', 'a stream']]) {
      await open(name);
      await soft(playing());
      await sleep(1500);
      const d = await drawn();
      const mode = await js(`document.querySelector('[data-testid=player-mode]')?.innerText ?? ''`);
      check(`PIX-9 360p ${how}: Clear view on by itself and drawing`, (await clearBtn()) === 'true' && d > 3, `drawn ${d}; ${mode}`);
    }
    // Side by side for the screenshot: the canvas over half the picture.
    await js(`${vid}.pause()`);
    await shot('pix9-clear-on');
    const errs = await js(`(() => { const v = ${vid}; return v.error ? v.error.message : ''; })()`);
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'C' }); win.webContents.sendInputEvent({ type: 'char', keyCode: 'c' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'C' });
    await sleep(500);
    check('PIX-9 C turns it off for this video (the plain video shows)', (await clearBtn()) === 'false' && (await drawn()) === -1 && !errs, `button ${await clearBtn()}`);
    await shot('pix9-clear-off');

    // ================= PIX-8: why it will not play =================
    // A file that was deleted after the library saw it.
    fs.rmSync(video('gone.mp4'));
    await open('gone.mp4');
    await soft(waitFor(async () => !!(await problem()), 15000));
    let p = await problem();
    check('PIX-8 a deleted file: "not there any more", with Show in folder and Try again', p?.kind === 'missing' && /not there/i.test(p.title) && p.fixes.includes('show') && p.fixes.includes('retry'), JSON.stringify(p));
    await shot('pix8-missing');
    // Incomplete MP4 (moov missing).
    await open('cut short.mp4');
    await soft(waitFor(async () => (await problem())?.kind === 'incomplete', 15000));
    p = await problem();
    check('PIX-8 an incomplete MP4: says the index is missing, shows FFmpeg\'s words, offers Repair', p?.kind === 'incomplete' && /moov atom not found/i.test(p.text) && p.fixes.includes('repair'), p?.title);
    await shot('pix8-incomplete');
    // Stops before its end: the card, and no jump to the next video.
    await open('stops early.mkv');
    await soft(playing());
    const playedFor = await js(`(() => { const v = ${vid}; return v ? v.duration : 0; })()`);
    await soft(waitFor(async () => (await problem())?.kind === 'ended-early', 40000));
    p = await problem();
    check('PIX-8 a video that stops before its end shows why, and does not go on to the next video', p?.kind === 'ended-early' && /stops at/i.test(p.title) && (await nameNow()).includes('stops early'), `${p?.title} · still on "${await nameNow()}" · stream ${Number(playedFor).toFixed(1)} s`);
    await shot('pix8-ended-early');
    // Repair a copy: written next to it, then played.
    await js(`document.querySelector('[data-testid=play-problem] [data-fix=repair]').click()`);
    const fixingShown = await soft(waitFor(async () => js(`!!document.querySelector('[data-testid=play-problem-fixing]')`), 3000));
    await soft(waitFor(async () => js(`!!document.querySelector('[data-testid=player-repaired]')`), 120000));
    await soft(playing());
    const rep = path.join(M, 'stops early (repaired).mp4');
    // The repaired copy plays: marked "Repaired copy", or (once the library has found the new file) as itself.
    const chip = await js(`!!document.querySelector('[data-testid=player-repaired]')`);
    const nowName = await nameNow();
    const left = await problem();
    check('PIX-8 Repair a copy writes "… (repaired).mp4" beside it, plays it, and leaves the original alone',
      fs.existsSync(rep) && (chip || nowName.includes('(repaired)')) && !left && fs.existsSync(video('stops early.mkv')),
      `${fs.existsSync(rep) ? `${(fs.statSync(rep).size / 1024).toFixed(0)} KB` : 'no copy'} · progress shown ${fixingShown} · chip ${chip} · playing "${nowName}" · card ${left?.title ?? 'gone'}`);
    await shot('pix8-repaired');
    await js(`${vid}?.pause()`);
  } catch (e) {
    check('no unexpected error', false, e.stack ?? String(e));
    await shot('error');
  } finally {
    await setSettings({ portfolio: { dir: null, folders: {} } }).catch(() => {});
    fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
    const failed = results.filter(r => !r.pass).length;
    console.log(`\n${results.length - failed}/${results.length} passed`);
    app.exit(failed ? 1 : 0);
  }
}
