// End-to-end check of 1.2.8 in the built app: PIX-26 (Check for mix-ups for one person's folder) and PIX-25 (videos per
// person written for People Portfolio when a label is added or removed). Uses the made-up sorted folder of e2e-127.
// Run: npm run e2e:128. Screenshots + results.json land in e2e-output/128/.
import fs from 'node:fs';
import path from 'node:path';
import { makeFolder } from './e2e-127.mjs';

const OUT = process.env.CLEARUP_E2E_DIR, ROOT = path.join(OUT, 'Sorted'), BACKUP = path.join(OUT, 'People backup');
const results = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));

export default async function run(win, app) {
  const check = (name, pass, detail = '') => { results.push({ name, pass: !!pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'} ${name} ${detail}`); };
  const js = c => win.webContents.executeJavaScript(c, true);
  const until = async (f, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f().catch(() => false)) return true; await sleep(80); } return false; };
  const q = s => `document.querySelector(${JSON.stringify(s)})`;
  const byText = t => `[...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(t)}))`;
  const shot = async n => { await sleep(350); await win.webContents.capturePage().then(i => fs.writeFileSync(path.join(OUT, `${n}.png`), i.toPNG())).catch(e => console.log('no screenshot', n, String(e))); };
  const tree = () => fs.readdirSync(ROOT).filter(d => !d.startsWith('.')).sort().map(d => `${d} ${fs.readdirSync(path.join(ROOT, d)).filter(f => f.endsWith('.jpg')).length}`).join(', ');
  const mixes = () => js(`[...document.querySelectorAll('[data-mix]')].map(e => e.innerText.replace(/\\s+/g, ' ')).join(' | ')`);
  const open = async who => {
    await until(() => js(`!!${q(`[data-photos-person="${who}"]`)}`));
    await js(`${q(`[data-photos-person="${who}"]`)}.click()`);
    await until(() => js(`!!${q('[data-testid=mix-open-one]')}`));
    await js(`${q('[data-testid=mix-open-one]')}.click()`);
  };
  try {
    win.setSize(1320, 860);
    await js('window.clearup.photos.folders()');
    await makeFolder(path.join(process.env.CLEARUP_USER_DATA, 'facedata', 'faces.db'));
    await js(`window.clearup.portfolio.setDir(${JSON.stringify(BACKUP)})`);

    // ---- PIX-25: "ravi" is in People Portfolio, "Asha" is not ----
    const counts = () => { try { return JSON.parse(fs.readFileSync(path.join(BACKUP, 'pixhaven-videos.json'), 'utf8')).people; } catch { return null; } };
    const vids = path.join(OUT, 'Videos'); fs.mkdirSync(vids, { recursive: true });
    const files = ['a.mp4', 'b.mkv', 'c.jpg'].map((n, i) => { const p = path.join(vids, n); fs.writeFileSync(p, Buffer.alloc(5000 + i, i + 1)); const s = fs.statSync(p); return { path: p, size: s.size, mtime: Math.floor(s.mtimeMs) }; });
    await js(`window.clearup.tags.addLabel(${JSON.stringify(files)}, 'Ravi', null)`);
    await js(`window.clearup.tags.addLabel(${JSON.stringify(files.slice(0, 1))}, 'Asha', null)`);
    check('PIX-25 a label with their name counts the videos (not the photo)', await until(async () => counts()?.[0]?.videos === 2), JSON.stringify(counts()));
    check('PIX-25 only people who are in People Portfolio', counts()?.length === 1 && counts()[0].name === 'ravi');
    const id = await js(`window.clearup.tags.labels().then(l => l.find(x => x.name === 'Ravi').id)`);
    await js(`window.clearup.tags.removeLabel(${JSON.stringify([files[1].path])}, ${id})`);
    check('PIX-25 a label taken off: one less', await until(async () => counts()?.[0]?.videos === 1), JSON.stringify(counts()));

    // ---- PIX-26 ----
    await js('location.reload()').catch(() => {});
    await until(() => js(`!!${byText('Photos')} || !!${byText('Images')}`));
    await js(`(${byText('Images')} ?? ${byText('Photos')}).click()`);
    await until(() => js(`!!${q('[data-known]')}`));
    await js(`${q('[data-known]')}.click()`);
    await open('Asha');
    win.setSize(940, 700); await sleep(700);
    const fits = await js(`(() => { const b = [...${q('[data-testid=mix-open-one]')}.parentElement.children].map(e => e.getBoundingClientRect()); return { right: Math.round(Math.max(...b.map(r => r.right))), width: innerWidth }; })()`);
    check('PIX-26 the buttons fit a narrow window', fits.right <= fits.width, JSON.stringify(fits));
    await shot('0-narrow');
    win.setSize(1320, 860); await sleep(400);
    check('PIX-26 the button is on one person, for that person', await until(() => js(`${q('[data-testid=mix-check]')}.innerText.includes('Check for mix-ups: Asha')`)));
    check('PIX-26 only what concerns that folder', await until(async () => (await js(`document.querySelectorAll('[data-mix]').length`)) === 1, 30000) && !(await mixes()).includes('Person 3'), await mixes());
    await shot('1-one-person');
    const before = tree();
    await js(`${q('[data-mix] input')}.click()`);
    await until(() => js(`!!${byText('Move 8')}`));
    await js(`${byText('Move 8')}.click()`);
    check('PIX-26 the photos move', await until(async () => tree() === 'Asha 12, Person 3 3, Person 5 9, Person 6 8, Ravi 10', 40000), tree());
    check('PIX-26 nothing left for that person', await until(() => js(`document.body.innerText.includes('No mix-ups found for Asha.')`), 30000));
    await until(() => js(`!!${byText('Undo last move')} && !${byText('Undo last move')}.disabled`));
    await js(`${byText('Undo last move')}.click()`);
    check('PIX-26 Undo puts them back', await until(async () => tree() === before, 40000), tree());
    await until(() => js(`document.querySelectorAll('[data-mix]').length === 1`), 30000);
    await js(`${byText('Close')}.click()`);
    const back = () => js(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'People').click()`);
    await back();
    await open('Ravi');
    check('PIX-26 someone who looks like this person', await until(async () => (await mixes()).startsWith('Person 3 (3 photos) looks like Ravi'), 30000), await mixes());
    await js(`${byText('Close')}.click()`); await back();
    await open('Person 3');
    await until(() => js(`document.querySelectorAll('[data-mix]').length === 1`), 30000);
    await js(`${q('[data-mix] input')}.click()`); await until(() => js(`!!${byText('Move 3')}`)); await js(`${byText('Move 3')}.click()`);
    await until(async () => tree() === 'Asha 20, Person 5 9, Ravi 13', 40000);
    await until(() => js(`document.body.innerText.includes('No mix-ups found for Person 3.')`), 30000);
    await js(`${byText('Close')}.click()`);
    check('PIX-26 everyone moved out: back to the people', await until(() => js(`!!${q('[data-photos-person="Ravi"]')} && !${q('[data-photos-person="Person 3"]')}`)), tree());
  } catch (e) { check('e2e run', false, String(e?.stack ?? e)); await shot('error').catch(() => {}); }
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  app.exit(results.every(r => r.pass) ? 0 : 1);
}
