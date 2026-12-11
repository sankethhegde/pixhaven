// 1.2.1: with "Small window when minimised" on, minimising PixHaven moves the playing video into the browser's own
// picture-in-picture window (always on top, at the side of the screen). The main process calls window.__pixhavenPip
// (true on minimise, false on restore) with a user gesture, which picture-in-picture needs.
import { api } from './api';

const playing = () => [...document.querySelectorAll<HTMLVideoElement>('video[data-testid=player-video]')]
  .find(v => v.isConnected && !v.paused && !v.ended && v.readyState >= 2) ?? null;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
// Chromium pauses a video without sound the moment the window is hidden (before the main process asks for the small
// window): the one paused just now, as the window went away, is the one to carry on.
let lastPause: { v: HTMLVideoElement; at: number } | null = null;
document.addEventListener('pause', e => {
  const v = e.target as HTMLVideoElement;
  if (v.dataset?.testid === 'player-video' && document.hidden) lastPause = { v, at: performance.now() };
}, true);

async function pip(on: boolean): Promise<'on' | 'off' | 'none'> {
  if (!on) {
    if (document.pictureInPictureElement) await document.exitPictureInPicture().catch(() => {});
    return 'off';
  }
  if (document.pictureInPictureElement) return 'on';
  // The next video of a playlist may still be starting: wait a little for it.
  let v = playing();
  if (!v && lastPause && performance.now() - lastPause.at < 1500 && lastPause.v.isConnected) {
    v = lastPause.v;
    await v.play().catch(() => {});
  }
  lastPause = null;
  for (let i = 0; !v && i < 16; i++) { await wait(250); v = playing(); }
  if (!v) return 'none';
  try { await v.requestPictureInPicture(); } catch { return 'none'; }
  const video = v;
  video.addEventListener('leavepictureinpicture', () => {
    // Its "back to tab" button leaves it playing: show PixHaven again. Its close button pauses it: stay as you are.
    // The video went away (the next one started): the main process puts the new one in the small window.
    if (!video.isConnected) { void api.pipAgain(); return; }
    if (!video.paused) void api.restoreWindow();
  }, { once: true });
  return 'on';
}

(window as unknown as { __pixhavenPip?: typeof pip }).__pixhavenPip = pip;
