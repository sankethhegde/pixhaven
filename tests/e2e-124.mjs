// End-to-end check of 1.2.4 (Jira PIX-10…PIX-13, PIX-18) in the built app:
//   PIX-10 a paused video costs (almost) no processor time and loads no labels over and over; a new label still shows,
//   PIX-11 Saver mode: the Home slideshow stays still, Clear view only with its button,
//   PIX-12 the slideshow shows screen-sized copies; the original is untouched,
//   PIX-13 labels are not written into a damaged file again until it changes, and stay in PixHaven,
//   PIX-18 Home's cards: moved and resized with the mouse and keyboard, kept, reset, in all three layouts.
// Run: npm run e2e:124. Screenshots + results.json land in e2e-output/124/.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { FFMPEG_DIR } from './make-media.mjs';

const OUT = process.env.CLEARUP_E2E_DIR;
const M = path.join(OUT, 'Media');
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
  const drawn = () => js(`!!document.querySelector('[data-testid=clear-view]')`);
  const slide = () => js(`document.querySelector('[data-testid=home-slideshow] [data-current]')?.dataset.slide ?? ''`);
  /** Processor time of the whole app over `ms`, as % of one core. */
  const cpu = async ms => {
    const sum = () => app.getAppMetrics().reduce((a, m) => a + (m.cpu.cumulativeCPUUsage ?? 0), 0);
    const a = sum(), t = Date.now(); await sleep(ms);
    return ((sum() - a) / ((Date.now() - t) / 1000)) * 100;
  };
  const cards = () => js(`Object.fromEntries([...document.querySelectorAll('[data-dash]')].map(e => [e.dataset.dash, e.dataset.grid.split(',').map(Number)]))`);
  const boxOf = (id, sel = '') => js(`(() => { const e = document.querySelector('[data-dash="${id}"] ${sel}'.trim()); const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  const mouse = (type, x, y) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [] });
  async function drag(x, y, dx, dy, mid) {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) }); await sleep(60);
    mouse('mouseDown', x, y); await sleep(60);
    for (let i = 1; i <= 12; i++) { mouse('mouseMove', x + dx * i / 12, y + dy * i / 12); await sleep(30); }
    if (mid) await mid();
    mouse('mouseUp', x + dx, y + dy); await sleep(350);
  }
  const click = id => js(`document.querySelector('[data-testid=${id}]').click()`).then(() => sleep(400));
  const clash = c => { const l = Object.entries(c); return l.some(([a, [x, y, w, h]]) => l.some(([b, [x2, y2, w2, h2]]) => a !== b && x < x2 + w2 && x2 < x + w && y < y2 + h2 && y2 < y + h)); };
  const cutOff = () => js(`[...document.querySelectorAll('[data-dash]')].filter(e => { const c = e.querySelector('.ph-dash > *:not([data-testid=home-slideshow])'); if (!c) return false; return c.scrollHeight > c.clientHeight + 2; }).map(e => e.dataset.dash)`);

  try {
    while (!win.isVisible()) await sleep(100);
    win.focus();
    win.setSize(1440, 900);
    win.webContents.setBackgroundThrottling(false);
    for (let i = 0; ; i++) { try { fs.rmSync(M, { recursive: true, force: true }); fs.mkdirSync(M, { recursive: true }); break; } catch (e) { if (i > 20) throw e; await sleep(500); } }
    const sharp = (await import('sharp')).default;
    for (let i = 0; i < 4; i++) await sharp({ create: { width: 6000, height: 4000, channels: 3, background: ['#c65', '#5a8', '#58c', '#a5c'][i] } }).jpeg().toFile(path.join(M, `Photo ${i + 1}.jpg`));
    const hash = () => crypto.createHash('sha1').update(fs.readFileSync(path.join(M, 'Photo 1.jpg'))).digest('hex');
    const before = hash();
    const ff = path.join(FFMPEG_DIR, WIN ? 'ffmpeg.exe' : 'ffmpeg');
    const make = (name, args) => { const r = spawnSync(ff, ['-v', 'error', ...args, '-y', path.join(M, name)]); if (r.status) throw new Error(`${name}: ${r.stderr}`); };
    make('low direct.mp4', ['-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=40', '-c:v', 'libopenh264', '-b:v', '600k', '-pix_fmt', 'yuv420p', '-movflags', '+faststart']);
    make('other.mp4', ['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25:duration=10', '-c:v', 'libopenh264', '-b:v', '600k', '-pix_fmt', 'yuv420p']);
    make('damaged.mp4', ['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25:duration=10', '-c:v', 'mpeg4', '-q:v', '5', '-movflags', '+faststart']);
    const bad = path.join(M, 'damaged.mp4');
    { const b = fs.readFileSync(bad); fs.writeFileSync(bad, b.subarray(0, Math.floor(b.length * 0.6))); }

    for (const w of await js('window.clearup.watch.list()')) await js(`window.clearup.watch.remove(${JSON.stringify(w.path)})`);
    await setSettings({ look: 'lumen', theme: 'dark', homeLayout: {}, lite: { on: false, keep: ['watch', 'updates', 'writeTags', 'people'] } });
    await waitFor('Your library at a glance');
    await js(`window.clearup.watch.add(${JSON.stringify(M)})`);
    await waitFor(async () => (await js('window.clearup.watch.list()')).every(w => w.state === 'ready'), 30000);

    // ================= PIX-12 =================
    await nav('Videos'); await nav('Home');
    await waitFor(async () => js(`(() => { const i = document.querySelector('[data-testid=home-slideshow] [data-current] img'); return !!i && i.complete && i.naturalWidth > 0; })()`), 20000);
    const pic = await js(`(() => { const i = document.querySelector('[data-testid=home-slideshow] [data-current] img'); return { src: i.src, w: i.naturalWidth, h: i.naturalHeight }; })()`);
    check('PIX-12 the slideshow shows a screen-sized copy of a 6000x4000 photo', pic.src.startsWith('clearup://preview/') && pic.w === 1920 && pic.h === 1280, JSON.stringify(pic));
    check('PIX-12 the original photo is not changed', hash() === before);

    // ================= PIX-11 =================
    const s0 = await slide();
    check('PIX-11 Saver mode off: the slideshow moves on by itself', await soft(waitFor(async () => (await slide()) !== s0, 12000)));
    await setSettings({ lite: { on: true, keep: ['watch', 'updates', 'writeTags', 'people'] } });
    await sleep(1500);
    const s1 = await slide(); await sleep(8000); const s2 = await slide();
    const drift = await js(`document.querySelectorAll('[data-testid=home-slideshow] .ph-kenburns').length`);
    check('PIX-11 Saver mode on: the slideshow stays still', s1 === s2 && drift === 0, `${s1} → ${s2}, ${drift} moving`);
    const idleHome = await cpu(4000);
    check('PIX-11 Home in Saver mode costs almost nothing', idleHome < 8, `${idleHome.toFixed(1)}% of a core`);
    await js(`document.querySelector('[aria-label="Next photo"]').click()`);
    check('PIX-11 the next button still works', await soft(waitFor(async () => (await slide()) !== s2, 5000)));

    await nav('Videos');
    await waitFor(async () => js(`!!${videosPage}?.querySelector('[role=option][data-path$="low direct.mp4"]')`), 20000);
    await open('low direct.mp4'); await playing(); await sleep(1200);
    const autoOn = await drawn();
    await js(`document.querySelector('[data-testid=clear-button]').click()`);
    check('PIX-11 Saver mode: Clear view is off for 360p until its button is pressed', !autoOn && await soft(waitFor(drawn, 5000)), `by itself: ${autoOn}`);
    await js(`document.querySelector('[data-testid=clear-button]').click()`);

    // ================= PIX-10 =================
    await js(`${vid}.pause()`); await sleep(6000);
    const paused = await cpu(6000);
    check('PIX-10 a paused video leaves the processor alone', paused < 10, `${paused.toFixed(1)}% of a core`);
    await js(`${vid}.play()`); await sleep(1500);
    const play = await cpu(5000);
    check('PIX-10 playing 360p stays light', play < 60, `${play.toFixed(1)}% of a core`);
    await js(`${vid}.pause()`);
    await js(`window.clearup.tags.addLabel(${JSON.stringify([ref(path.join(M, 'other.mp4'))])}, 'Holiday', null)`);
    await nav('Home'); await nav('Videos'); await sleep(800);
    // Added the way a person does, in "Stars & labels" under the video.
    await js(`(() => { const i = document.querySelector('[data-testid=watch-page] [data-testid=tag-editor] input[aria-label="Add a label"]'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Holiday'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(300);
    await js(`document.querySelector('[data-testid=watch-page] [data-testid=tag-editor] input[aria-label="Add a label"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    const rec = await soft(waitFor(async () => js(`(document.querySelector('[data-testid=recommended]')?.innerText ?? '').includes('Holiday')`), 10000));
    check('PIX-10 Recommended still follows a label', rec, (await js(`document.querySelector('[data-testid=recommended]')?.innerText ?? '(none)'`)).replace(/\n/g, ' ').slice(0, 160));

    // ================= PIX-13 =================
    const log = path.join(app.getPath('userData'), 'logs', 'clearup.log');
    const fails = () => fs.readFileSync(log, 'utf8').split('\n').filter(l => l.includes('Could not write labels') && l.includes('damaged.mp4'));
    const n0 = fails().length;
    const label = n => js(`window.clearup.tags.addLabel(${JSON.stringify([ref(bad)])}, ${JSON.stringify(n)}, null)`);
    await label('One'); await soft(waitFor(() => fails().length === n0 + 1, 15000)); const n1 = fails().length;
    await label('Two'); await sleep(6000); const n2 = fails().length;
    const kept = Object.values((await js(`window.clearup.tags.forFiles(${JSON.stringify([ref(bad)])})`)).tags)[0]?.labels?.length;
    check('PIX-13 a damaged file is tried once, not again and again; its labels stay', n1 === n0 + 1 && n2 === n1 && kept === 2, `tries ${n1 - n0}, then ${n2 - n1}; ${kept} labels · ${fails().at(-1)?.slice(-90)}`);
    fs.appendFileSync(bad, Buffer.alloc(10)); await label('Three');
    check('PIX-13 it is tried again once the file has changed', await soft(waitFor(() => fails().length > n2, 15000)));

    // ================= PIX-18 =================
    await setSettings({ lite: { on: false, keep: ['watch', 'updates', 'writeTags', 'people'] } });
    await nav('Home'); await sleep(800);
    await shot('home-before');
    const spot = id => js(`(() => { const r = document.querySelector('[data-testid=${id}]').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })()`);
    const was = await spot('home-library');
    await click('home-customise'); await sleep(500);
    const now = await spot('home-library');
    let c = await cards();
    check('PIX-18 Customise starts from the same layout, nothing overlapping', Object.keys(c).length === 8 && !clash(c) && Math.abs(was[0] - now[0]) < 60 && Math.abs(was[1] - now[1]) < 30, `${was} → ${now} · ${JSON.stringify(c)}`);
    check('PIX-18 no card is cut off at the start', !(await cutOff()).length, (await cutOff()).join(', '));
    await shot('home-customising');
    let b = await boxOf('home-library');
    const target = await boxOf('home-done');
    await drag(b.x + b.w / 2, b.y + 30, target.x - b.x, target.y - b.y, () => shot('home-dragging'));
    let c2 = await cards();
    check('PIX-18 a card dragged onto another moves there', c2['home-library'][0] === c['home-done'][0] && c2['home-library'][0] !== c['home-library'][0] && !clash(c2), `${c['home-library']} → ${c2['home-library']}`);
    b = await boxOf('home-library', '[data-dash-size]');
    await drag(b.x + b.w / 2, b.y + b.h / 2, -110, 90);
    let c3 = await cards();
    check('PIX-18 dragging the corner resizes it', c3['home-library'][2] === c2['home-library'][2] - 1 && c3['home-library'][3] === c2['home-library'][3] + 2 && !clash(c3), `${c2['home-library']} → ${c3['home-library']}`);
    const key = (k, shift) => js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', shiftKey: ${!!shift}, bubbles: true }))`).then(() => sleep(300));
    await js(`document.querySelector('[data-dash=home-labels]').focus()`);
    await key('ArrowUp'); const c4 = await cards();
    const focus = await js(`document.activeElement?.dataset.dash`);
    await key('ArrowDown', true); const c5 = await cards();
    check('PIX-18 the keyboard moves and resizes, and the card keeps the focus', c4['home-labels'][1] < c3['home-labels'][1] && focus === 'home-labels' && c5['home-labels'][3] === c4['home-labels'][3] + 1 && !clash(c5), `${c3['home-labels']} → ${c4['home-labels']} → ${c5['home-labels']}, focus ${focus}`);
    await click('home-done-customising'); await sleep(400);
    await shot('home-arranged');
    const saved = (await js('window.clearup.getSettings()')).homeLayout?.lumen;
    await nav('Videos'); await nav('Home'); await sleep(500);
    const again = await cards();
    check('PIX-18 the arrangement is saved and comes back', saved?.length === 8 && JSON.stringify(again) === JSON.stringify(c5) || Object.entries(c5).every(([k, v]) => String(again[k]) === String(v)), JSON.stringify(again['home-library']));
    check('PIX-18 after Done the cards work as before', await js(`!document.querySelector('[data-dash-move]') && !document.querySelector('.ph-dash[inert]')`));
    win.setSize(920, 700); await sleep(900);
    check('PIX-18 a narrow window stacks the cards, none lost', (await js(`!!document.querySelector('[data-narrow]')`)) && Object.keys(await cards()).length === 8 && await js(`document.documentElement.scrollWidth <= innerWidth`), await js(`document.querySelector('[data-testid=dash-grid]').dataset.narrow ?? 'grid'`));
    await shot('home-narrow');
    win.setSize(1440, 900); await sleep(600);
    for (const look of ['darkroom', 'studio']) {
      await setSettings({ look }); await sleep(1200);
      check(`PIX-18 ${look} keeps its own layout until customised`, !(await js(`!!document.querySelector('[data-dash]')`)));
      await shot(`${look}-before`);
      await click('home-customise'); await sleep(500);
      c = await cards();
      check(`PIX-18 ${look}: Customise shows every card, none overlapping or cut off`, Object.keys(c).length === (look === 'studio' ? 9 : 8) && !clash(c) && !(await cutOff()).length, `${JSON.stringify(c)} cut: ${await cutOff()}`);
      await shot(`${look}-customising`);
      await click('home-reset');
      check(`PIX-18 ${look}: Reset layout goes back`, !(await js(`!!document.querySelector('[data-dash]')`)) && !(await js('window.clearup.getSettings()')).homeLayout?.[look]);
    }
    await setSettings({ look: 'glass' }); await sleep(1000); await shot('glass-arranged');
    check('PIX-18 looks built on Lumen share its arrangement', Object.keys(await cards()).length === 8);
    await setSettings({ look: 'lumen', homeLayout: {} });
  } catch (e) {
    results.push({ name: '1.2.4', pass: false, detail: String(e?.stack ?? e) });
    console.log(String(e?.stack ?? e));
    await shot('error');
  }
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  app.exit(0);
}
