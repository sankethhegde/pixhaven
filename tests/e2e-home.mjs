// End-to-end check of 1.2.0 in the built app: the Home dashboard (library counts, top labels without hidden ones, what
// was done, time), Saver mode's new name, the Lumen rail, and a picture as the app background (viewer, Settings, Remove).
// Run: npm run e2e:home. Screenshots + results.json land in e2e-output/home/.
import fs from 'node:fs';
import path from 'node:path';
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
    await sleep(600);
    try { fs.writeFileSync(path.join(OUT, `${name}.png`), (await win.webContents.capturePage()).toPNG()); } catch (e) { console.log(`screenshot ${name} skipped: ${e.message}`); }
  }
  const tid = id => js(`document.querySelector('[data-testid=${id}]')?.innerText ?? ''`);

  try {
    while (!win.isVisible()) await sleep(100);
    win.setSize(1440, 900);
    win.webContents.setBackgroundThrottling(false);
    // Windows can hold a just-deleted folder for a moment (a watcher from the last run): try again for a few seconds.
    for (let i = 0; ; i++) { try { fs.rmSync(M, { recursive: true, force: true }); fs.mkdirSync(M, { recursive: true }); break; } catch (e) { if (i > 20) throw e; await sleep(500); } }
    const sharp = (await import('sharp')).default;
    for (let i = 1; i <= 5; i++) await sharp({ create: { width: 640, height: 400, channels: 3, background: ['#c65', '#5a8', '#58c', '#ca5', '#a5c'][i - 1] } }).jpeg().toFile(path.join(M, `Photo ${i}.jpg`));
    const ff = path.join(FFMPEG_DIR, WIN ? 'ffmpeg.exe' : 'ffmpeg');
    for (const [n, p] of [['one', 'testsrc'], ['two', 'testsrc2']]) spawnSync(ff, ['-v', 'error', '-f', 'lavfi', '-i', `${p}=size=320x240:rate=10:duration=3`, '-c:v', 'mpeg4', '-y', path.join(M, `${n}.mp4`)]);
    for (const w of await js('window.clearup.watch.list()')) await js(`window.clearup.watch.remove(${JSON.stringify(w.path)})`);
    // A clean start: no labels or password left from an earlier run of this test.
    if ((await js('window.clearup.privacy.status()')).hasPassword) await js(`window.clearup.privacy.removePassword('e2e-test-pass')`);
    for (const l of await js('window.clearup.tags.labels()')) await js(`window.clearup.tags.deleteLabel(${l.id})`);
    await js(`window.clearup.setSettings({ background: { path: null, blur: 18, dim: 55 }, lite: { on: false, keep: ['watch', 'updates', 'attic'] } })`);
    await waitFor('Your library at a glance');

    // ---- the rail: grouped, with dividers, every tab still found by its name ----
    const rail = await js(`[...document.querySelectorAll('nav > button')].map(b => b.innerText.replace(/\\s+/g, ' ').trim())`);
    const dividers = await js(`document.querySelectorAll('nav > div.h-px').length`);
    check('Rail: every tab, in Browse / Create / Organise order, with 4 dividers',
      JSON.stringify(rail) === JSON.stringify(['Home', 'Library', 'Photos', 'Videos', 'Attic', 'Upscale', 'Image Generator', 'Video editor', 'Wallpapers', 'Sort by person', 'Tidy up', 'Settings']) && dividers === 4,
      `${rail.join(', ')} · ${dividers} dividers`);

    // ---- library counts ----
    await js(`window.clearup.watch.add(${JSON.stringify(M)})`);
    await waitFor(async () => (await tid('home-summary')).includes('5 photos and 2 videos'), 20000);
    const summary = await tid('home-summary');
    const lib = await tid('home-library');
    check('Home: the summary and Library card count the watched photos and videos', summary.includes('5 photos and 2 videos in 1 watched folder') && /5\s*Photos/.test(lib) && /2\s*Videos/.test(lib) && lib.includes('2 not watched yet'), `${summary} | ${lib.replace(/\n/g, ' ')}`);

    // ---- top labels, most used first; a hidden label is left out ----
    const ref = f => { const p = path.join(M, f); const st = fs.statSync(p); return { path: p, size: st.size, mtime: st.mtimeMs }; };
    const all = [1, 2, 3, 4, 5].map(i => ref(`Photo ${i}.jpg`));
    await js(`window.clearup.tags.addLabel(${JSON.stringify(all.slice(0, 2))}, 'Beach', null)`);
    await js(`window.clearup.tags.addLabel(${JSON.stringify(all)}, 'Trips', null)`);
    await js(`window.clearup.tags.addLabel(${JSON.stringify(all.slice(0, 3))}, 'Secret', null)`);
    await nav('Videos'); await nav('Home');   // labels given elsewhere show when Home opens again
    await waitFor(async () => (await tid('top-labels')).includes('Secret'), 10000);
    const before = (await tid('top-labels')).split('\n').filter(Boolean);
    await js(`window.clearup.privacy.setPassword(null, 'e2e-test-pass')`);
    const secret = (await js('window.clearup.tags.labels()')).find(l => l.name === 'Secret');
    await js(`window.clearup.privacy.hideLabel(${secret.id}, true)`);
    await nav('Videos'); await nav('Home');   // Home reads the dashboard when it opens
    await waitFor(async () => !(await tid('top-labels')).includes('Secret'), 10000);
    const after = (await tid('top-labels')).split('\n').filter(Boolean);
    check('Top labels: most used first, with counts', before[0] === 'Trips' && before[1] === '5' && before.indexOf('Secret') < before.indexOf('Beach'), before.join(' '));
    check('Top labels: a hidden label is left out', !after.includes('Secret') && after.includes('Trips') && after.includes('Beach'), after.join(' '));

    // ---- what you've done + time: counted in the main process ----
    const d = await js('window.clearup.dashboard()');
    check('Dashboard: every count is there (0 to start) and time has 7 days', ['upscaled', 'generated', 'converted', 'sorted', 'tidied', 'dupesRemoved', 'wallpapers'].every(k => d.counts[k] === 0) && d.time.days.length === 7 && typeof d.since === 'number',
      JSON.stringify(d.counts));
    const done = await tid('home-done');
    check('Home: "What you\'ve done" shows the six counts', ['Upscaled', 'Generated', 'Videos made', 'Sorted by person', 'Tidied up', 'Wallpapers'].every(t => done.includes(t)), done.replace(/\n/g, ' '));
    check('Home: Time in PixHaven shows today, this week and all time', /today/.test(await tid('home-time')) && /This week/.test(await tid('home-time')) && /All time/.test(await tid('home-time')));
    await shot('01-home');

    // ---- Saver mode: the new name everywhere ----
    const card = await tid('lite-card');
    await js(`document.querySelector('[data-testid=lite-card] [role=switch]').click()`);
    await soft(waitFor(async () => !!(await js(`!!document.querySelector('[data-testid=lite-badge]')`)), 5000));
    const badge = await tid('lite-badge');
    await nav('Settings');
    const settingsText = await text();
    check('Saver mode: Home card, rail badge and Settings use the new name; "Light mode" is gone', card.includes('Saver mode is off') && badge.includes('Saver mode') && settingsText.includes('Keep these in Saver mode') && !settingsText.includes('Light mode') && !(await text()).includes('Light mode is'),
      `${card.split('\n')[0]} | ${badge}`);
    await js(`window.clearup.setSettings({ lite: { on: false, keep: ['watch', 'updates', 'attic'] } }).then(s => window.dispatchEvent(new CustomEvent('pixhaven:settings', { detail: s })))`);

    // ---- app background: from the photo viewer ----
    await nav('Library');
    await js(`window.__clearupLibrary(${JSON.stringify(M)})`);
    await waitFor(async () => !!(await js(`!!document.querySelector('[role=option][data-path$="Photo 5.jpg"]')`)), 15000);
    await js(`document.querySelector('[role=option][data-path$="Photo 5.jpg"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await waitFor(async () => !!(await js(`!!document.querySelector('[data-testid=viewer-set-background]')`)), 10000);
    await js(`document.querySelector('[data-testid=viewer-set-background]').click()`);
    await waitFor(async () => !!(await js(`!!document.querySelector('[data-testid=app-bg]')`)), 5000);
    const set = await js('window.clearup.getSettings()');
    const html = await js(`document.documentElement.hasAttribute('data-bg')`);
    const panel = await js(`getComputedStyle(document.documentElement).getPropertyValue('--panel').trim()`);
    check('Viewer: "Use as background" sets the picture behind the app; panels turn see-through', set.background.path?.endsWith('Photo 5.jpg') && html && /rgba|^#[0-9a-f]{8}$/i.test(panel), `${set.background.path} · --panel ${panel}`);
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await sleep(500);

    // ---- Settings: blur / darken, then Remove ----
    await nav('Settings');
    await waitFor(async () => !!(await js(`!!document.querySelector('[data-testid=background-picker] input[aria-label="Background blur"]')`)), 5000);
    await js(`(() => { const r = document.querySelector('[aria-label="Background darkness"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(r, '70'); r.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await waitFor(async () => (await js('window.clearup.getSettings()')).background.dim === 70, 5000);
    const dim = await js(`getComputedStyle(document.querySelector('[data-testid=app-bg]')).getPropertyValue('--bg-dim').trim()`);
    check('Settings: the Darken slider changes the background', dim === '0.7', `--bg-dim ${dim}`);
    await shot('02-settings-background');
    await nav('Home'); await sleep(800); await shot('03-home-background');
    await js(`document.querySelector('[data-testid=background-remove]').click()`);
    await waitFor(async () => !(await js(`!!document.querySelector('[data-testid=app-bg]')`)), 5000);
    check('Remove: the background and see-through panels are gone', !(await js(`document.documentElement.hasAttribute('data-bg')`)) && (await js('window.clearup.getSettings()')).background.path === null);
  } catch (e) {
    results.push({ name: 'home', pass: false, detail: String(e?.stack ?? e) });
    console.log(String(e?.stack ?? e));
  }
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  app.exit(0);
}
