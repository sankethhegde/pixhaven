// End-to-end check of 1.2.1 in the built app: the small player (a video keeps playing in a corner when you change tabs;
// drag to a corner, resize, back to the video, close, the setting, one video at a time), the small window when
// minimised (picture-in-picture), and the three looks (Lumen, Darkroom, Studio) with their sidebars and Home layouts.
// Run: npm run e2e:mini. Screenshots + results.json land in e2e-output/mini/.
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
  const videosPage = `document.querySelector('[data-testid=videos-page]')`;
  const vid = `document.querySelector('video[data-testid=player-video]')`;
  const state = () => js(`(() => { const v = ${vid}; const m = document.querySelector('[data-testid=mini-player]'); const r = m?.getBoundingClientRect();
    return { mini: !!m, inMini: !!(m && v && m.contains(v)), inPage: !!(v && v.closest('[data-testid=watch-page]')), paused: v ? v.paused : null, t: v ? v.currentTime : -1,
      corner: m?.dataset.corner ?? null, rect: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null,
      side: Math.round(document.querySelector('nav[data-sidebar]')?.getBoundingClientRect().right ?? 0), vw: innerWidth, vh: innerHeight }; })()`);
  const setSettings = patch => js(`window.clearup.setSettings(${JSON.stringify(patch)}).then(s => { window.dispatchEvent(new CustomEvent('pixhaven:settings', { detail: s })); return s; })`);
  // Real mouse input (pointer capture needs a real pointer).
  async function drag(from, to, steps = 8) {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: from.x, y: from.y });
    win.webContents.sendInputEvent({ type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1 });
    for (let i = 1; i <= steps; i++) {
      const x = Math.round(from.x + ((to.x - from.x) * i) / steps), y = Math.round(from.y + ((to.y - from.y) * i) / steps);
      win.webContents.sendInputEvent({ type: 'mouseMove', x, y, button: 'left', modifiers: ['leftButtonDown'] });
      await sleep(30);
    }
    win.webContents.sendInputEvent({ type: 'mouseUp', x: to.x, y: to.y, button: 'left', clickCount: 1 });
    await sleep(500);
  }
  const playIn = async (name) => {
    await js(`[...${videosPage}.querySelectorAll('[role=option][data-path]')].find(e => e.dataset.path.endsWith(${JSON.stringify(name)})).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await soft(waitFor(async () => { const s = await state(); return s.inPage && s.paused === false && s.t > 0.3; }, 20000));
  };

  try {
    while (!win.isVisible()) await sleep(100);
    win.setSize(1440, 900);
    win.webContents.setBackgroundThrottling(false);
    for (let i = 0; ; i++) { try { fs.rmSync(M, { recursive: true, force: true }); fs.mkdirSync(M, { recursive: true }); break; } catch (e) { if (i > 20) throw e; await sleep(500); } }
    const sharp = (await import('sharp')).default;
    for (let i = 1; i <= 6; i++) await sharp({ create: { width: 640, height: 400, channels: 3, background: ['#c65', '#5a8', '#58c', '#ca5', '#a5c', '#5cc'][i - 1] } }).jpeg().toFile(path.join(M, `Photo ${i}.jpg`));
    const ff = path.join(FFMPEG_DIR, WIN ? 'ffmpeg.exe' : 'ffmpeg');
    for (const [n, p] of [['one', 'testsrc'], ['two', 'testsrc2']]) spawnSync(ff, ['-v', 'error', '-f', 'lavfi', '-i', `${p}=size=640x360:rate=25:duration=60`, '-c:v', 'mpeg4', '-q:v', '5', '-y', path.join(M, `${n}.mp4`)]);
    for (const w of await js('window.clearup.watch.list()')) await js(`window.clearup.watch.remove(${JSON.stringify(w.path)})`);
    await js(`localStorage.removeItem('mini.box'); localStorage.removeItem('watch.theatre')`);
    await setSettings({ look: 'lumen', miniPlayer: true, pipOnMinimize: false, theme: 'dark', background: { path: null, blur: 18, dim: 55 } });
    await waitFor('Your library at a glance');
    await js(`window.clearup.watch.add(${JSON.stringify(M)})`);

    // ---- small player ----
    await nav('Videos');
    await waitFor(async () => (await js(`${videosPage}?.querySelectorAll('[role=option][data-path]').length ?? 0`)) === 2, 30000);
    await playIn('one.mp4');
    const before = await state();
    await nav('Home');
    await sleep(1500);
    const s1 = await state();
    check('Changing tabs while a video plays: it carries on in the small player (not restarted)', s1.mini && s1.inMini && s1.paused === false && s1.t > before.t,
      `mini ${s1.mini} · playing ${s1.paused === false} · ${before.t.toFixed(1)} s → ${s1.t.toFixed(1)} s`);
    check('Small player: bottom-right, 480 × 270 to start, clear of the edges', s1.corner === 'br' && s1.rect.w === 480 && s1.rect.h === 270 && s1.rect.x === s1.vw - 496 && s1.rect.y === s1.vh - 286, JSON.stringify(s1.rect));
    await js(`document.querySelector('[data-testid=mini-player]').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`);
    await shot('01-mini-on-home');

    // drag to the top-left: it snaps there (beside the sidebar)
    await drag({ x: s1.rect.x + 200, y: s1.rect.y + 140 }, { x: 420, y: 160 });
    const s2 = await state();
    check('Dragged up and left it snaps to the top-left corner, beside the sidebar', s2.corner === 'tl' && s2.rect.x === s2.side + 16 && s2.rect.y === 16 && s2.paused === false,
      `${s2.corner} ${JSON.stringify(s2.rect)} · sidebar ends at ${s2.side}`);
    // resize from its inner (bottom-right) corner
    await drag({ x: s2.rect.x + s2.rect.w - 4, y: s2.rect.y + s2.rect.h - 4 }, { x: s2.rect.x + s2.rect.w + 116, y: s2.rect.y + s2.rect.h + 40 });
    const s3 = await state();
    check('Dragging its inner corner makes it bigger (16:9 kept, top-left corner stays put)', s3.rect.w >= 590 && s3.rect.w <= 600 && Math.abs(s3.rect.h - Math.round(s3.rect.w * 9 / 16)) <= 1 && s3.rect.x === s2.rect.x && s3.rect.y === 16,
      JSON.stringify(s3.rect));
    const saved = JSON.parse(await js(`localStorage.getItem('mini.box')`) ?? '{}');
    check('Its corner and size are remembered', saved.corner === 'tl' && saved.w === s3.rect.w, JSON.stringify(saved));
    await shot('02-mini-moved-resized');

    // the Studio look: same player, other sidebar
    await nav('Library');
    await sleep(800);
    check('Still playing in the small player on another tab (Library)', (await state()).inMini && (await state()).paused === false);

    // back to the video
    const t4 = (await state()).t;
    await js(`document.querySelector('[data-testid=mini-player] [aria-label="Back to the video"]').click()`);
    await sleep(1200);
    const s4 = await state();
    const onVideos = await js(`!!document.querySelector('[data-testid=watch-page]') && document.querySelector('nav button[aria-current=page]')?.innerText.trim()`);
    check('"Back to the video" opens Videos with the video in its place, still playing', !s4.mini && s4.inPage && s4.paused === false && s4.t >= t4 && onVideos === 'Videos',
      `tab ${onVideos} · in page ${s4.inPage} · ${t4.toFixed(1)} → ${s4.t.toFixed(1)} s`);

    // double-click goes back too
    await nav('Home');
    await sleep(800);
    await js(`document.querySelector('[data-testid=mini-controls]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await sleep(1000);
    const dbl = await state();
    check('Double-clicking the small player goes back to the video', !dbl.mini && dbl.inPage && dbl.paused === false);

    // close: pauses and puts it away
    await nav('Home');
    await sleep(800);
    await js(`document.querySelector('[data-testid=mini-player] [aria-label="Close the small player"]').click()`);
    await sleep(600);
    const s5 = await state();
    check('Closing the small player pauses the video and puts it away', !s5.mini && s5.paused === true, JSON.stringify({ mini: s5.mini, paused: s5.paused }));
    await nav('Videos');
    await sleep(600);
    check('…and the video is back on its watch page, paused', (await state()).inPage && (await state()).paused === true);

    // the setting off: the old way (it pauses)
    await setSettings({ miniPlayer: false });
    await js(`${vid}.play()`, true);
    await soft(waitFor(async () => (await state()).paused === false, 5000));
    await nav('Home');
    await sleep(800);
    const s6 = await state();
    check('Setting off: changing tabs pauses the video, no small player', !s6.mini && s6.paused === true, JSON.stringify({ mini: s6.mini, paused: s6.paused }));
    await setSettings({ miniPlayer: true });
    await nav('Videos');

    // ---- small window when minimised (picture-in-picture) ----
    const toggle = `document.querySelector('[data-testid=pip-toggle]')`;
    check('Watch page: "Small window when minimised" is there, off to start', (await js(`${toggle}?.getAttribute('aria-pressed')`)) === 'false');
    await js(`${toggle}.click()`);
    await sleep(600);
    check('Switching it on saves the setting', (await js(`${toggle}.getAttribute('aria-pressed')`)) === 'true' && (await js('window.clearup.getSettings()')).pipOnMinimize === true);
    await js(`${vid}.play()`, true);
    await soft(waitFor(async () => (await state()).paused === false, 5000));
    win.minimize();
    const inPip = await soft(waitFor(() => js(`document.pictureInPictureElement?.dataset.testid === 'player-video'`), 8000));
    const pipPlaying = await js(`document.pictureInPictureElement ? !document.pictureInPictureElement.paused : false`);
    check('Minimised while playing: the video goes into a small window on the desktop, still playing', inPip && pipPlaying, `pip ${inPip} · playing ${pipPlaying}`);
    win.restore();
    const out = await soft(waitFor(() => js(`!document.pictureInPictureElement`), 6000));
    check('Restored: the small window closes and the video is back in PixHaven', out && (await state()).inPage && (await state()).paused === false);
    // the small window's "back to tab" button (it leaves the video playing): PixHaven comes back on screen
    win.minimize();
    await soft(waitFor(() => js(`!!document.pictureInPictureElement`), 8000));
    await js(`document.exitPictureInPicture()`, true);
    const back = await soft(waitFor(async () => !win.isMinimized(), 6000));
    check('Leaving the small window with the video playing brings PixHaven back', back && (await state()).paused === false);
    // off: minimising leaves the video where it is
    await js(`${toggle}.click()`);
    await sleep(500);
    win.minimize();
    await sleep(2000);
    const noPip = await js(`!document.pictureInPictureElement`);
    win.restore();
    await sleep(800);
    check('Off: minimising does not open a small window', noPip && (await js('window.clearup.getSettings()')).pipOnMinimize === false);
    await js(`${vid}.pause()`);

    // ---- looks ----
    const labels = () => js(`[...document.querySelectorAll('nav > button')].map(b => b.innerText.replace(/\\s+/g, ' ').trim())`);
    const want = ['Home', 'Library', 'Photos', 'Videos', 'Attic', 'Upscale', 'Image Generator', 'Video editor', 'Wallpapers', 'Sort by person', 'Tidy up', 'Settings'];
    await nav('Settings');
    const options = await js(`[...document.querySelectorAll('[data-testid=look-picker] [role=radio]')].map(b => b.dataset.lookOption + ':' + b.getAttribute('aria-checked'))`);
    // 1.2.2 (PIX-3): five more looks after these three.
    check('Settings → Appearance: Lumen, Darkroom and Studio (then the 1.2.2 looks), Lumen in use', JSON.stringify(options) === JSON.stringify(['lumen:true', 'darkroom:false', 'studio:false', 'glass:false', 'spatial:false', 'skeuo:false', 'liquid:false', 'maximal:false']), options.join(' '));
    for (const look of ['darkroom', 'studio']) {
      await nav('Settings');
      await js(`document.querySelector('[data-testid=look-picker] [data-look-option=${look}]').click()`);
      await sleep(800);
      const attr = await js(`document.documentElement.dataset.look`);
      const side = await js(`document.querySelector('nav[data-sidebar]')?.dataset.sidebar`);
      const font = await js(`getComputedStyle(document.body).fontFamily`);
      const navs = await labels();
      check(`${look}: chosen in Settings, the sidebar has every tab by name`, attr === look && side === look && JSON.stringify(navs) === JSON.stringify(want), `${attr} · ${side} · ${navs.length} tabs`);
      check(`${look}: its own type`, look === 'darkroom' ? /IBM Plex Sans/.test(font) : /Geist/.test(font), font);
      await nav('Home');
      await soft(waitFor(async () => (await js(`document.querySelector('[data-testid=home-summary]')?.innerText ?? ''`)).includes('6 photos and 2 videos'), 15000));
      if (look === 'darkroom') {
        const hero = await js(`document.querySelector('[data-testid=home-hero]')?.innerText ?? ''`);
        await soft(waitFor(() => js(`document.querySelectorAll('[data-testid=contact-sheet] [data-recent-media] img').length >= 5`), 15000));
        const sheet = await js(`document.querySelectorAll('[data-testid=contact-sheet] [data-recent-media]').length`);
        check('Darkroom Home: big counts and a contact sheet of the 5 newest', /6 photos/.test(hero) && /2 videos/.test(hero) && sheet === 5, `${hero.replace(/\n/g, ' ')} · ${sheet} on the sheet`);
      } else {
        await soft(waitFor(() => js(`document.querySelectorAll('[data-testid=recent-wall] [data-recent-media] img').length >= 8`), 15000));
        const wall = await js(`document.querySelectorAll('[data-testid=recent-wall] [data-recent-media]').length`);
        const counts = await js(`Object.fromEntries([...document.querySelectorAll('nav > button[data-count]')].map(b => [b.innerText.trim(), b.dataset.count]))`);
        check('Studio Home: a wall of every recent photo and video; counts in the sidebar', wall === 8 && counts.Photos === '6' && counts.Videos === '2', `${wall} on the wall · ${JSON.stringify(counts)}`);
      }
      check(`${look} Home: the same cards (time, library, done, labels, Saver mode, appearance)`,
        (await js(`['home-time', 'home-library', 'home-done', 'home-labels', 'home-recent', 'lite-card', 'home-appearance', 'time-today'].every(t => document.querySelector('[data-testid=' + t + ']'))`)));
      await shot(`03-${look}-dark`);
      await setSettings({ theme: 'light' });
      await sleep(800);
      await shot(`04-${look}-light`);
      await setSettings({ theme: 'dark' });
      await sleep(500);
    }
    // the small player in another look, then back to Lumen from Home's own picker
    await nav('Videos');
    await js(`${vid}.play()`, true);
    await soft(waitFor(async () => (await state()).paused === false, 5000));
    await nav('Home');
    await sleep(1200);
    const s7 = await state();
    check('Studio: the small player keeps clear of the wider sidebar', s7.mini && (s7.corner !== 'tl' || s7.rect.x === s7.side + 16), `${s7.corner} ${JSON.stringify(s7.rect)} · sidebar ${s7.side}`);
    await shot('05-studio-mini');
    await js(`document.querySelector('[data-testid=mini-player] [aria-label="Close the small player"]').click()`);
    await js(`document.querySelector('[data-testid=home-appearance] [data-look-option=lumen]').click()`);
    await sleep(800);
    check('Home\'s Appearance card switches back to Lumen (the icon rail)', (await js(`document.documentElement.dataset.look`)) === 'lumen' && (await js(`document.querySelector('nav[data-sidebar]')?.dataset.sidebar`)) === 'rail' && (await js('window.clearup.getSettings()')).look === 'lumen');
  } catch (e) {
    check('e2e run', false, String(e?.stack ?? e));
  } finally {
    fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
    const failed = results.filter(r => !r.pass).length;
    console.log(`\n${results.length - failed}/${results.length} passed`);
    app.exit(failed ? 1 : 0);
  }
}
