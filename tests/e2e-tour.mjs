// A screenshot of every screen with sample photos and videos (dark and light), for reviewing the look of the app.
// Run: npm run e2e:tour. Screenshots land in e2e-output/tour/.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { FFMPEG_DIR } from './make-media.mjs';

const OUT = process.env.CLEARUP_E2E_DIR;
const M = path.join(OUT, 'Media');
const WIN = process.platform === 'win32';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];

export default async function run(win, app) {
  const js = code => win.webContents.executeJavaScript(code);
  const nav = label => js(`[...document.querySelectorAll('nav button')].find(b => b.innerText.trim() === ${JSON.stringify(label)})?.click()`).then(() => sleep(1500));
  async function shot(name) {
    win.webContents.invalidate();
    await sleep(800);
    fs.writeFileSync(path.join(OUT, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  }
  try {
    while (!win.isVisible()) await sleep(100);
    win.setSize(1440, 900);
    fs.rmSync(M, { recursive: true, force: true });
    fs.mkdirSync(path.join(M, 'Trips'), { recursive: true });
    const ff = path.join(FFMPEG_DIR, WIN ? 'ffmpeg.exe' : 'ffmpeg');
    const pats = ['testsrc', 'testsrc2', 'smptebars', 'rgbtestsrc', 'mandelbrot', 'life'];
    pats.forEach((p, i) => spawnSync(ff, ['-v', 'error', '-f', 'lavfi', '-i', `${p}=size=480x270:rate=10:duration=${4 + i}`, '-c:v', 'mpeg4', '-q:v', '5', '-y', path.join(i < 3 ? M : path.join(M, 'Trips'), `Video ${i + 1} ${p}.mp4`)]));
    const sharp = (await import('sharp')).default;
    const colors = ['#c65', '#5a8', '#58c', '#ca5', '#a5c', '#5cc'];
    for (let i = 0; i < 6; i++) await sharp({ create: { width: 800, height: 600, channels: 3, background: colors[i] } }).jpeg().toFile(path.join(M, `Photo ${i + 1}.jpg`));
    for (const w of await js('window.clearup.watch.list()')) await js(`window.clearup.watch.remove(${JSON.stringify(w.path)})`);
    await js(`window.clearup.watch.add(${JSON.stringify(M)})`);
    await sleep(3000);
    for (const theme of ['dark', 'light']) {
      await js(`window.clearup.setSettings({ theme: '${theme}' })`);
      await sleep(800);
      for (const page of ['Home', 'Library', 'Photos', 'Videos', 'Attic', 'Wallpapers', 'Video editor', 'Upscale', 'Image Generator', 'Sort by person', 'Tidy up', 'Settings']) {
        await nav(page);
        if (page === 'Library') { await js(`window.__clearupLibrary(${JSON.stringify(M)})`); await sleep(2500); }
        if (page === 'Videos') await sleep(1500);
        await shot(`${theme}-${page.replace(/\s+/g, '-').toLowerCase()}`);
      }
    }
    // The watch page (Theatre) and the details card, dark.
    await js(`window.clearup.setSettings({ theme: 'dark' })`);
    await nav('Videos');
    await js(`(t => t && t.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))([...document.querySelectorAll('[data-testid=videos-page] [role=option][data-path]')][0])`);
    await sleep(3000);
    await shot('dark-watch-page');
    results.push({ name: 'tour', pass: true, detail: '' });
  } catch (e) {
    results.push({ name: 'tour', pass: false, detail: String(e?.stack ?? e) });
  }
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  app.exit(0);
}
