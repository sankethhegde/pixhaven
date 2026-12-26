// End-to-end check of 1.2.6: a window that does not load is replaced (the first two are left empty here, as a stuck page
// process looks), opening PixHaven again brings its window up, folders are looked at only once the window is open, and a
// whole drive keeps its videos when something changes at its top.
// Run: npm run e2e:126. results.json lands in e2e-output/126/.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { asDrive } from './drive-letter.mjs';

const OUT = process.env.CLEARUP_E2E_DIR, DATA = process.env.CLEARUP_USER_DATA;
const results = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));

export default async function run(win, app) {
  const check = (name, pass, detail = '') => { results.push({ name, pass: !!pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'} ${name} ${detail}`); };
  const js = c => win.webContents.executeJavaScript(c, true);
  const until = async (f, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await sleep(100); } return false; };
  const logText = () => fs.readFileSync(path.join(DATA, 'logs', 'clearup.log'), 'utf8');
  let drive = null;
  try {
    const { BrowserWindow } = await import('electron');
    check('the window opens although the first two never loaded', await until(() => win.isVisible()));
    check('only the working window is left', BrowserWindow.getAllWindows().length === 1 && /What|Home|PixHaven/.test(await js('document.body.innerText')), `${BrowserWindow.getAllWindows().length} window(s)`);
    check('the log says so', (logText().match(/opening it again/g) ?? []).length === 2 && /Window shown after [\d.]+ s \(attempt 3\)/.test(logText()));

    win.hide(); await sleep(300);
    const second = spawn(process.execPath, ['.'], { env: process.env, stdio: 'ignore' });
    check('opening PixHaven again brings a hidden window up', await until(() => win.isVisible(), 20000));
    await new Promise(r => { if (second.exitCode !== null) r(); else second.once('exit', r); });
    win.minimize(); await until(() => win.isMinimized(), 3000);
    const third = spawn(process.execPath, ['.'], { env: process.env, stdio: 'ignore' });
    check('and a minimised one', await until(() => !win.isMinimized() && win.isVisible(), 20000));
    await new Promise(r => { if (third.exitCode !== null) r(); else third.once('exit', r); });

    if (process.platform === 'win32') {
      const dir = path.join(OUT, 'Drive');
      fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(path.join(dir, 'Trips'), { recursive: true });
      for (let i = 0; i < 20; i++) fs.writeFileSync(path.join(dir, 'Trips', `p${i}.jpg`), 'x'.repeat(100 + i));
      drive = asDrive(dir);
      const files = async () => (await js('window.clearup.watch.list()')).find(w => w.path === drive.root)?.files;
      await js(`window.clearup.watch.add(${JSON.stringify(drive.root)})`);
      check('a whole drive is indexed', await until(async () => (await files()) === 20), String(await files()));
      fs.writeFileSync(path.join(drive.root, 'at the top.jpg'), 'new');
      check('a new photo at the top of the drive is added, and the rest stays', await until(async () => (await files()) === 21, 8000), String(await files()));
      await sleep(1500);
      check('still so a moment later', (await files()) === 21, String(await files()));
      await js(`window.clearup.watch.remove(${JSON.stringify(drive.root)})`);
    }
  } catch (e) { check('e2e run', false, String(e?.stack ?? e)); }
  drive?.off();
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  app.exit(0);
}
