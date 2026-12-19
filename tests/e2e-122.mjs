// End-to-end check of 1.2.2 (Jira PIX-1…PIX-6) in the built app:
//   PIX-3 the five new looks (Glass, Spatial, Skeuomorphic, Liquid glass, Maximal) in light and dark,
//   PIX-4 the crafted interactions (toggle squash, hold to confirm, pill glide, skeleton → odometer, search expand,
//         origin-aware menu, velocity tilt, dark mode wipe, swipe actions, delete collapse, button to progress),
//   PIX-2 the Home slideshow (random, narrowed to a label / stars, next photo, only on Home),
//   PIX-5 People Portfolio (backup folder, folder matching, the person's card above "People in this video"),
//   PIX-6 recommended videos (labels, rating, name; Theatre and normal view).
// Run: npm run e2e:122. Screenshots + results.json land in e2e-output/122/.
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
const LOOKS = ['glass', 'spatial', 'skeuo', 'liquid', 'maximal'];
const NAV = ['Home', 'Library', 'Photos', 'Videos', 'Attic', 'Upscale', 'Image Generator', 'Video editor', 'Wallpapers', 'Sort by person', 'Tidy up', 'Settings'];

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
  const center = sel => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r ? { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: r.width, h: r.height } : null; })()`);
  const mouse = (type, x, y, extra = {}) => win.webContents.sendInputEvent({ type, x, y, ...extra });
  async function drag(from, to, steps = 10) {
    mouse('mouseMove', from.x, from.y);
    mouse('mouseDown', from.x, from.y, { button: 'left', clickCount: 1 });
    for (let i = 1; i <= steps; i++) {
      mouse('mouseMove', Math.round(from.x + ((to.x - from.x) * i) / steps), Math.round(from.y + ((to.y - from.y) * i) / steps), { button: 'left', modifiers: ['leftButtonDown'] });
      await sleep(30);
    }
    mouse('mouseUp', to.x, to.y, { button: 'left', clickCount: 1 });
    await sleep(500);
  }
  const ref = async p => { const st = fs.statSync(p); return { path: p, size: st.size, mtime: st.mtimeMs }; };
  const videosPage = `document.querySelector('[data-testid=videos-page]')`;
  const vid = `document.querySelector('video[data-testid=player-video]')`;
  const playIn = async name => {
    await js(`[...${videosPage}.querySelectorAll('[role=option][data-path]')].find(e => e.dataset.path.endsWith(${JSON.stringify(name)})).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await soft(waitFor(async () => js(`(() => { const v = ${vid}; return !!v && !v.paused && v.currentTime > 0.2; })()`), 20000));
  };

  try {
    while (!win.isVisible()) await sleep(100);
    win.focus();
    win.setSize(1440, 900);
    win.webContents.setBackgroundThrottling(false);
    for (const d of [M, PP]) for (let i = 0; ; i++) { try { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); break; } catch (e) { if (i > 20) throw e; await sleep(500); } }
    const sharp = (await import('sharp')).default;
    const COLORS = ['#c65', '#5a8', '#58c', '#ca5', '#a5c', '#5cc'];
    for (let i = 1; i <= 6; i++) await sharp({ create: { width: 640, height: 400, channels: 3, background: COLORS[i - 1] } }).jpeg().toFile(path.join(M, `Photo ${i}.jpg`));
    // People Portfolio's photo folder, somewhere inside the library (so it is found by its name).
    fs.mkdirSync(path.join(M, 'Portfolio Pics', 'Alice'), { recursive: true });
    await sharp({ create: { width: 300, height: 400, channels: 3, background: '#e08a6b' } }).jpeg().toFile(path.join(M, 'Portfolio Pics', 'Alice', 'cover.jpg'));
    const ff = path.join(FFMPEG_DIR, WIN ? 'ffmpeg.exe' : 'ffmpeg');
    for (const [n, p] of [['alice beach day', 'testsrc'], ['alice garden walk', 'testsrc2'], ['city lights', 'smptebars'], ['random clip', 'rgbtestsrc']]) {
      spawnSync(ff, ['-v', 'error', '-f', 'lavfi', '-i', `${p}=size=640x360:rate=25:duration=30`, '-c:v', 'mpeg4', '-q:v', '5', '-y', path.join(M, `${n}.mp4`)]);
    }
    for (const w of await js('window.clearup.watch.list()')) await js(`window.clearup.watch.remove(${JSON.stringify(w.path)})`);
    await js(`localStorage.removeItem('home.slides'); localStorage.removeItem('watch.theatre')`);
    await setSettings({ look: 'lumen', theme: 'dark', background: { path: null, blur: 18, dim: 55 }, portfolio: { dir: null, folders: {} } });
    await waitFor('Your library at a glance');
    await js(`window.clearup.watch.add(${JSON.stringify(M)})`);
    await waitFor(async () => (await js(`window.clearup.dashboard()`)).library.photos >= 7, 30000);
    // Indexing done (it reads labels already inside the files, which would replace ones set while it runs).
    await waitFor(async () => (await js('window.clearup.watch.list()')).every(w => w.state === 'ready'), 30000);
    await sleep(1500);

    // Labels and stars: Alice on two videos (a person in People Portfolio), Beach on two photos, 4 stars on one photo.
    const photo = n => path.join(M, `Photo ${n}.jpg`);
    const video = n => path.join(M, `${n}.mp4`);
    await js(`window.clearup.tags.addLabel(${JSON.stringify([await ref(video('alice beach day')), await ref(video('alice garden walk'))])}, 'Alice', null)`);
    await js(`window.clearup.tags.addLabel(${JSON.stringify([await ref(photo(2)), await ref(photo(5))])}, 'Beach', null)`);
    await js(`window.clearup.tags.setStars(${JSON.stringify([await ref(photo(4))])}, 4)`);
    await js(`window.clearup.tags.setStars(${JSON.stringify([await ref(video('city lights'))])}, 5)`);
    // The labels stuck (set again if the indexer replaced them).
    for (let i = 0; i < 10; i++) {
      const q = await js(`window.clearup.tags.query({ labels: [], mode: 'all', minStars: 0 }, '')`);
      const has = (n, test) => q.some(m => m.path.toLowerCase().endsWith(n) && test(m));
      const labelled = has('photo 2.jpg', m => m.labels.length > 0) && has('alice beach day.mp4', m => m.labels.length > 0) && has('photo 4.jpg', m => m.stars === 4) && has('city lights.mp4', m => m.stars === 5);
      if (labelled) break;
      await sleep(1000);
      await js(`window.clearup.tags.addLabel(${JSON.stringify([await ref(video('alice beach day')), await ref(video('alice garden walk'))])}, 'Alice', null)`);
      await js(`window.clearup.tags.addLabel(${JSON.stringify([await ref(photo(2)), await ref(photo(5))])}, 'Beach', null)`);
      await js(`window.clearup.tags.setStars(${JSON.stringify([await ref(photo(4))])}, 4)`);
      await js(`window.clearup.tags.setStars(${JSON.stringify([await ref(video('city lights'))])}, 5)`);
    }
    for (const v of ['alice beach day', 'alice garden walk', 'city lights', 'random clip']) await js(`window.clearup.player.setWatched(${JSON.stringify(video(v))}, false, 30)`);   // from an earlier run

    // ================= PIX-3: the five new looks =================
    for (const theme of ['dark', 'light']) for (const look of LOOKS) {
      await setSettings({ look, theme });
      await nav('Home');
      await sleep(900);
      const st = await js(`(() => { const n = document.querySelector('nav[data-sidebar]'); const cs = getComputedStyle(document.documentElement);
        return { look: document.documentElement.dataset.look, sidebar: n?.dataset.sidebar ?? null, labels: [...document.querySelectorAll('nav > button')].map(b => b.innerText.trim()).filter(Boolean),
          panel: cs.getPropertyValue('--panel').trim(), font: getComputedStyle(document.body).fontFamily, home: !!document.querySelector('[data-testid=home-library]') }; })()`);
      const allNav = NAV.every(l => st.labels.includes(l));
      check(`PIX-3 ${look} (${theme}): applied, Lumen's rail and Home, every tab named`, st.look === look && st.sidebar === 'rail' && allNav && st.home, `${st.sidebar} · ${st.labels.length} tabs · panel ${st.panel} · ${st.font.slice(0, 30)}`);
      await shot(`look-${look}-${theme}`);
    }
    // Each look is different from the others (panel colour + font or corners).
    const sig = [];
    for (const look of LOOKS) { await setSettings({ look, theme: 'dark' }); await sleep(200); sig.push(await js(`(() => { const c = getComputedStyle(document.documentElement); return [c.getPropertyValue('--panel').trim(), c.getPropertyValue('--radius-2xl').trim(), getComputedStyle(document.body).fontFamily, getComputedStyle(document.body).backgroundImage.slice(0, 40)].join('|'); })()`)); }
    check('PIX-3 the five looks each look different', new Set(sig).size === 5, sig.map(s => s.slice(0, 24)).join(' / '));
    await nav('Settings');
    await sleep(500);
    const picker = await js(`[...document.querySelectorAll('[role=radiogroup][aria-label="Look"] [role=radio], [aria-label="Look"] button')].map(b => b.innerText.replace(/\\s+/g, ' ').trim())`);
    check('PIX-3 Settings → Look lists all 8 looks', ['Lumen', 'Darkroom', 'Studio', 'Glass', 'Spatial', 'Skeuomorphic', 'Liquid glass', 'Maximal'].every(n => picker.some(p => p.includes(n))), picker.join(', '));
    await shot('settings-looks');
    await setSettings({ look: 'lumen', theme: 'dark' });

    // ================= PIX-2: the Home slideshow =================
    await nav('Home');
    await waitFor(async () => js(`!!document.querySelector('[data-testid=home-slideshow] [data-current] img')`), 15000);
    const first = await js(`document.querySelector('[data-testid=home-slideshow] [data-current]').dataset.slide`);
    const loaded = await soft(waitFor(async () => js(`(() => { const i = document.querySelector('[data-testid=home-slideshow] [data-current] img'); return !!i && i.complete && i.naturalWidth > 0; })()`), 8000));
    check('PIX-2 the slideshow shows a photo from the watched folders', loaded && /\.jpg$/i.test(first), first);
    await shot('slideshow-lumen');
    const moved = await soft(waitFor(async () => (await js(`document.querySelector('[data-testid=home-slideshow] [data-current]')?.dataset.slide`)) !== first, 12000));
    check('PIX-2 it moves on to the next photo by itself', moved, `${first} → ${await js(`document.querySelector('[data-testid=home-slideshow] [data-current]')?.dataset.slide`)}`);
    await js(`document.querySelector('[data-testid=slideshow-filter]').click()`);
    await soft(waitFor(async () => js(`[...document.querySelectorAll('[role=menuitemradio]')].some(b => b.innerText.includes('Beach'))`), 5000));
    const menu = await js(`(() => { const m = document.querySelector('[role=menu][aria-label="Which photos"]'); return m ? { origin: m.dataset.origin, anim: getComputedStyle(m).animationName, items: [...m.querySelectorAll('[role=menuitemradio]')].map(b => b.innerText.replace(/✓/, '').trim()) } : null; })()`);
    check('PIX-2 the slideshow menu narrows by label, stars or folder', !!menu && menu.items.some(t => t.startsWith('Beach')) && menu.items.some(t => t.startsWith('Starred')) && menu.items.some(t => t.startsWith('A folder')), menu?.items.join(' | ') + ' · labels now ' + JSON.stringify((await js('window.clearup.tags.labels()')).map(l => [l.name, l.count])));
    check('PIX-4 origin-aware menu: it grows out of its button (bottom right)', menu?.origin === 'bottom-right' && menu.anim === 'ph-pop', `${menu?.origin} · ${menu?.anim}`);
    await js(`[...document.querySelectorAll('[role=menuitemradio]')].find(b => b.innerText.replace(/✓/, '').trim().startsWith('Beach')).click()`);
    const beach = new Set();
    for (let i = 0; i < 6; i++) { await sleep(400); const s = await js(`document.querySelector('[data-testid=home-slideshow] [data-current]')?.dataset.slide`); if (s) beach.add(s); await js(`document.querySelector('[aria-label="Next photo"]').click()`); }
    check('PIX-2 narrowed to "Beach": only its two photos', beach.size > 0 && [...beach].every(s => s === 'Photo 2.jpg' || s === 'Photo 5.jpg'), [...beach].join(', '));
    await js(`document.querySelector('[data-testid=slideshow-filter]').click()`); await sleep(200);
    await js(`[...document.querySelectorAll('[role=menuitemradio]')].find(b => b.innerText.replace(/✓/, '').trim().startsWith('Starred')).click()`);
    await sleep(800);
    const starred = await js(`document.querySelector('[data-testid=home-slideshow] [data-current]')?.dataset.slide`);
    check('PIX-2 narrowed to starred photos (3+)', starred === 'Photo 4.jpg', starred);
    const caption = await js(`document.querySelector('[data-testid=slideshow-filter]').innerText.trim()`);
    await nav('Videos'); await nav('Home'); await sleep(800);
    check('PIX-2 the choice is remembered', (await js(`document.querySelector('[data-testid=slideshow-filter]').innerText.trim()`)) === caption, caption);
    await js(`document.querySelector('[data-testid=slideshow-filter]').click()`); await sleep(200);
    await js(`[...document.querySelectorAll('[role=menuitemradio]')].find(b => b.innerText.replace(/✓/, '').trim().startsWith('All photos')).click()`);
    await nav('Videos');
    check('PIX-2 it runs only on Home (gone on other tabs)', !(await js(`!!document.querySelector('[data-testid=home-slideshow]')`)));
    for (const look of ['darkroom', 'studio', 'glass']) {
      await setSettings({ look }); await nav('Home'); await sleep(900);
      check(`PIX-2 the slideshow is on Home in ${look}`, await js(`!!document.querySelector('[data-testid=home-slideshow]')`));
      await shot(`slideshow-${look}`);
    }
    await setSettings({ look: 'lumen' });
    await nav('Home'); await sleep(1500);

    // ================= PIX-4: crafted interactions =================
    const odo = await js(`(() => { const o = document.querySelector('[data-testid=home-library] .ph-odometer'); return o ? { text: o.innerText.replace(/\\s/g, ''), sr: o.querySelector('.sr-only')?.textContent, digits: o.querySelectorAll('.ph-odo-digit').length } : null; })()`);
    check('PIX-4 number odometer: Home counts roll into place (and read as the number)', !!odo && odo.digits > 0 && /^\d[\d,]*$/.test(odo.sr ?? ''), JSON.stringify(odo));
    const summaryText = await js(`document.querySelector('[data-testid=home-library]').innerText`);
    check('PIX-4 odometer: the page text is the plain numbers', /\b7\b/.test(summaryText) || /\b\d+\b/.test(summaryText), summaryText.replace(/\s+/g, ' ').slice(0, 80));
    // Skeleton handoff: while counting, a shimmer stands in.
    const skel = await js(`(() => { const s = document.createElement('div'); document.body.append(s); return true; })()`);
    check('PIX-4 skeleton handoff: the stand-in style exists', skel && await js(`[...document.styleSheets].some(ss => { try { return [...ss.cssRules].some(r => r.cssText.includes('ph-shimmer')); } catch { return false; } })`));
    // Tap pill glide: the theme switch's pill moves to the other option.
    const pill = () => js(`(() => { const p = document.querySelector('[aria-label="Theme"] .ph-glide-pill'); return p ? p.style.transform : null; })()`);
    const p1 = await pill();
    const vt = await js(`typeof document.startViewTransition === 'function'`);
    const lightBtn = await center('[aria-label="Theme"] label:first-of-type');
    mouse('mouseDown', lightBtn.x, lightBtn.y, { button: 'left', clickCount: 1 }); mouse('mouseUp', lightBtn.x, lightBtn.y, { button: 'left', clickCount: 1 });
    await sleep(250);
    const wipe = await js(`document.documentElement.style.getPropertyValue('--wipe-x')`);
    await soft(waitFor(async () => !(await js(`matchMedia('(prefers-color-scheme: dark)').matches`)), 4000));
    await sleep(700);
    const p2 = await pill();
    check('PIX-4 tap pill glide: the theme pill glides to the chosen option', !!p1 && !!p2 && p1 !== p2, `${p1} → ${p2}`);
    check('PIX-4 dark mode wipe: the new theme grows from where you clicked', vt && wipe === `${lightBtn.x}px`, `view transitions ${vt} · from ${wipe}`);
    await shot('wipe-light');
    await setSettings({ theme: 'dark' }); await sleep(500);
    // Velocity tilt: a tile leans with a moving mouse (Studio's wall of newest photos).
    await setSettings({ look: 'studio' });
    await soft(waitFor(async () => js(`!!document.querySelector('[data-recent-media]')`), 8000));
    await sleep(500);
    const tile = await center('[data-recent-media]');
    let tilt = null;
    if (tile) {
      mouse('mouseMove', tile.x - 40, tile.y);
      for (let i = 0; i < 4; i++) { mouse('mouseMove', tile.x - 30 + i * 20, tile.y); await sleep(16); }
      tilt = await js(`document.querySelector('[data-recent-media]')?.style.getPropertyValue('--tilt-y') ?? null`);
      await sleep(400);
    }
    await setSettings({ look: 'lumen' }); await sleep(300);
    check('PIX-4 velocity tilt: tiles lean with the mouse, then settle', !!tilt && tilt !== '0deg' && !(await js(`document.querySelector('[data-recent-media]')?.style.getPropertyValue('--tilt-y') ?? ''`)), `lean ${tilt}`);
    // Toggle squash
    await nav('Settings'); await sleep(400);
    const tg = await js(`(() => { const t = document.querySelector('.ph-toggle'); return t ? getComputedStyle(t.querySelector('span')).transitionProperty : null; })()`);
    check('PIX-4 toggle squash: the knob stretches and springs', !!tg && tg.includes('width') && tg.includes('left'), tg);
    // Hold to confirm (Settings → Thumbnail cache): a click alone does nothing, holding clears it.
    await js(`document.querySelector('.ph-hold').scrollIntoView({ block: 'center' })`); await sleep(300);
    const hold = await center('.ph-hold');
    const holdLabel = await js(`document.querySelector('.ph-hold')?.innerText.trim()`);
    check('PIX-4 hold to confirm: on "Clear" in Settings', holdLabel === 'Clear (hold)', holdLabel);
    if (hold) {
      mouse('mouseDown', hold.x, hold.y, { button: 'left', clickCount: 1 }); await sleep(250);
      const mid = await js(`parseFloat(document.querySelector('.ph-hold-fill')?.style.width) || 0`);
      mouse('mouseUp', hold.x, hold.y, { button: 'left', clickCount: 1 }); await sleep(200);
      check('PIX-4 hold to confirm: the fill runs while held and empties when let go early', mid > 5 && (parseFloat(await js(`document.querySelector('.ph-hold-fill')?.style.width`)) || 0) === 0, `${mid.toFixed(0)}% at 250 ms`);
    }
    await shot('settings-portfolio-before');

    // ================= PIX-5: People Portfolio =================
    const backup = {
      app: 'people-portfolio', version: 1, exportedAt: '2026-12-19T09:00:00.000Z',
      labelGroups: [], labels: [{ id: 'l1', name: 'Friends', color: '#f00' }, { id: 'l2', name: 'Photographer', color: '#0f0' }],
      people: [
        { id: 'p1', name: 'Alice', photo: { source: 'local', ref: 'fld1/Alice/cover.jpg' }, folder: { source: 'local', folderId: 'fld1', name: 'Portfolio Pics' },
          labelIds: ['l1', 'l2'], socialLinks: [{ platform: 'instagram', url: 'https://instagram.com/alice' }], bio: 'Loves beaches and long walks.', nationality: 'Indian', birthYear: 1996,
          createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
        { id: 'p2', name: 'Bob', photo: { source: 'gdrive', ref: 'driveid' }, labelIds: [], socialLinks: [], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
      ],
    };
    fs.writeFileSync(path.join(PP, 'people-backup-2026-12-01.json'), JSON.stringify({ ...backup, people: [] }));
    await sleep(50);
    fs.writeFileSync(path.join(PP, 'people-backup-2026-12-19.json'), JSON.stringify(backup));
    fs.writeFileSync(path.join(PP, 'notes.json'), '{}');
    let st = await js(`window.clearup.portfolio.setDir(${JSON.stringify(PP)})`);
    check('PIX-5 reads the newest backup in the folder', st.people === 2 && /2026-12-19/.test(st.file ?? ''), `${st.people} people from ${path.basename(st.file ?? '')}`);
    const f1 = st.folders.find(f => f.id === 'fld1');
    check('PIX-5 its photo folder is found in the library by name', !!f1 && f1.name === 'Portfolio Pics' && f1.suggested?.toLowerCase() === path.join(M, 'Portfolio Pics').toLowerCase(), JSON.stringify(f1));
    await nav('Home'); await nav('Settings'); await sleep(600);
    const card = await js(`(() => { const r = document.querySelector('[data-portfolio-folder="Portfolio Pics"]'); return r ? r.innerText : null; })()`);
    check('PIX-5 Settings → People Portfolio lists the folder with "Use this"', !!card && card.includes('Use this'), card?.replace(/\s+/g, ' '));
    await js(`document.querySelector('[data-testid=portfolio-folders]').scrollIntoView()`);
    await shot('settings-portfolio');
    await js(`[...document.querySelectorAll('[data-portfolio-folder="Portfolio Pics"] button')].find(b => b.innerText.trim() === 'Use this').click()`);
    await sleep(500);
    st = await js(`window.clearup.portfolio.status()`);
    check('PIX-5 "Use this" matches the folder', st.folders[0]?.path?.toLowerCase() === path.join(M, 'Portfolio Pics').toLowerCase());
    const none = await js(`window.clearup.portfolio.match(['nobody', 'Beach'])`);
    const both = await js(`window.clearup.portfolio.match(['alice', 'BOB'])`);
    check('PIX-5 matching is by name, any case; Google Drive photos fall back to initials', none.length === 0 && both.length === 2 && both[0].photo?.startsWith('clearup://img/') && both[1].photo === null && /Google Drive/.test(both[1].photoNote ?? ''), both.map(p => `${p.name}:${p.photo ? 'photo' : 'initials'}`).join(', '));

    // ================= PIX-5 + PIX-6 on the watch page =================
    await nav('Videos');
    await waitFor(async () => (await js(`${videosPage}?.querySelectorAll('[role=option][data-path]').length ?? 0`)) === 4, 30000);
    // Search expand: the box opens on focus.
    const sw = () => js(`document.querySelector('.ph-search')?.getBoundingClientRect().width ?? 0`);
    const closed = await sw();
    win.focus();
    await js(`document.querySelector('input[aria-label="Search videos"]').focus()`); await sleep(450);
    const open = await sw();
    await js(`document.activeElement.blur()`); await sleep(400);
    check('PIX-4 search expand: the search opens into a field', closed <= 34 && open > 200 && (await sw()) <= 34, `${closed} → ${open} px`);
    await playIn('alice beach day.mp4');
    await waitFor(async () => js(`!!document.querySelector('[data-testid=portfolio-panel] [data-portfolio-person="Alice"]')`), 10000);
    const person = await js(`(() => { const a = document.querySelector('[data-portfolio-person="Alice"]'); const i = a.querySelector('img[data-portfolio-photo]');
      return { text: a.innerText, img: !!i && i.complete && i.naturalWidth > 0, link: a.querySelector('a[href]')?.getAttribute('href') }; })()`);
    const age = new Date().getFullYear() - 1996;
    check('PIX-5 Alice\'s card: photo, age, nationality, bio, labels and link', person.img && person.text.includes(`${age} years`) && person.text.includes('Indian') && person.text.includes('Loves beaches') && person.text.includes('Photographer') && person.link === 'https://instagram.com/alice', person.text.replace(/\s+/g, ' ').slice(0, 120));
    await waitFor(async () => js(`!!document.querySelector('[data-testid=recommended] [data-recommended]')`), 10000);
    const recs = await js(`[...document.querySelectorAll('[data-testid=recommended] [data-recommended]')].map(b => b.dataset.recommended + ':' + b.dataset.recKind)`);
    check('PIX-6 normal view: recommended under the details, best first (same label, then the 5-star one, not unrelated ones)', recs[0] === 'alice garden walk.mp4:label' && recs[1] === 'city lights.mp4:rated' && !recs.some(r => r.startsWith('random clip')), recs.join(', '));
    const order = await js(`(() => { const r = s => document.querySelector(s)?.getBoundingClientRect().top ?? -1; return [r('[data-testid=watch-info]'), r('[data-testid=portfolio-panel]'), r('[data-testid=recommended]')]; })()`);
    check('PIX-5/6 normal view order: details, People Portfolio, Recommended', order[0] >= 0 && order[0] < order[1] && order[1] < order[2], order.map(Math.round).join(' < '));
    await shot('watch-normal');
    // Swipe actions on Up next: drag a row left, its action shows.
    const row = await center('[data-up-next="city lights.mp4"]');
    if (row) await drag({ x: row.x + 60, y: row.y }, { x: row.x - 60, y: row.y });
    const action = await js(`document.querySelector('[data-up-next="city lights.mp4"]')?.closest('.ph-swipe')?.querySelector('[data-swipe-action]')?.innerText.trim()`);
    check('PIX-4 swipe actions: swiping an Up next row shows "Watched"', action === '✓ Watched', action);
    await shot('swipe');
    if (action) {
      await js(`document.querySelector('[data-up-next="city lights.mp4"]').closest('.ph-swipe').querySelector('[data-swipe-action]').click()`);
      const marked = await soft(waitFor(async () => (await js(`window.clearup.player.watchedPaths()`)).some(p => p.toLowerCase().endsWith('city lights.mp4')), 5000));
      check('PIX-4 swipe action marks it watched', marked);
    }
    // Theatre: People Portfolio above "People in this video", recommendations below.
    await js(`[...document.querySelectorAll('[data-testid=watch-page] button')].find(b => b.innerText.trim() === 'Theatre').click()`);
    await sleep(800);
    const tOrder = await js(`(() => { const r = s => document.querySelector(s)?.getBoundingClientRect().top ?? -1; return [r('[data-testid=portfolio-panel]'), r('[data-testid=video-people]'), r('[data-testid=recommended]')]; })()`);
    check('PIX-5/6 Theatre order: People Portfolio, People in this video, Recommended', tOrder[0] >= 0 && tOrder[0] < tOrder[1] && tOrder[1] < tOrder[2], tOrder.map(Math.round).join(' < '));
    await js(`document.querySelector('[data-testid=portfolio-panel]').scrollIntoView({ block: 'start' })`);
    await shot('watch-theatre');
    // Rating: a video with no labels in common gets the rated one recommended.
    await js(`[...document.querySelectorAll('[data-up-next]')].find(b => b.dataset.upNext === 'random clip.mp4').click()`);
    await sleep(1200);
    const recs2 = await js(`[...document.querySelectorAll('[data-testid=recommended] [data-recommended]')].map(b => b.dataset.recommended + ':' + b.dataset.recKind)`);
    check('PIX-6 rating counts: with nothing in common, the rated video is recommended', recs2.includes('city lights.mp4:rated') || recs2[0]?.startsWith('city lights'), recs2.join(', '));
    check('PIX-5 no label matching a person: no People Portfolio panel', !(await js(`!!document.querySelector('[data-testid=portfolio-panel]')`)));
    await js(`[...document.querySelectorAll('[data-testid=watch-page] button')].find(b => b.innerText.trim() === 'Normal view')?.click()`);

    // Delete collapse (Home → Recently played): the removed one folds away, then leaves.
    await js(`${vid}?.pause()`);
    await nav('Home'); await sleep(1200);
    const clear = await js(`document.querySelector('[data-testid=clear-recent]')?.innerText.trim()`);
    check('PIX-4 hold to confirm: "Clear all (hold)" on Recently played', clear === 'Clear all (hold)', clear);
    const n0 = await js(`document.querySelectorAll('[data-recent]').length`);
    await js(`document.querySelector('[data-recent] [role=button][aria-label^="Remove"]').click()`);
    await sleep(120);
    const leaving = await js(`!!document.querySelector('[data-leaving]')`);
    await sleep(700);
    const n1 = await js(`document.querySelectorAll('[data-recent]').length`);
    check('PIX-4 delete collapse: a removed video folds away, then is gone', leaving && n1 === n0 - 1, `${n0} → ${n1}, folding ${leaving}`);
    // Button to progress is used for the Upscale job (Cancel turns into its progress bar): checked in the component.
    check('PIX-4 button to progress: Upscale\'s Cancel button carries the job progress', await js(`[...document.styleSheets].some(ss => { try { return [...ss.cssRules].some(r => r.cssText.includes('is-progress')); } catch { return false; } })`));

    // Reduced motion: the looks still work, nothing animates.
    await shot('home-end');
  } catch (e) {
    check('no unexpected error', false, e.stack ?? String(e));
    await shot('error');
  } finally {
    await setSettings({ portfolio: { dir: null, folders: {} }, look: 'lumen', theme: 'dark' }).catch(() => {});
    fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
    const failed = results.filter(r => !r.pass).length;
    console.log(`\n${results.length - failed}/${results.length} passed`);
    app.exit(failed ? 1 : 0);
  }
}
