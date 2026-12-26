// 1.2.6: PixHaven once ran without its window: the page's process never started working, "ready-to-show" never came, and
// opening PixHaven again only reached that same copy. The window is now shown as soon as its page has loaded or painted;
// when neither happens it is replaced, and after two replacements PixHaven starts itself again (once).
// Time is counted in ticks of a timer, so a main process that was busy (a sleeping disk) is not taken for a stuck window.
import type { BrowserWindow } from 'electron';

export interface GuardOptions {
  /** Makes a window (not shown) and loads the page in it. `attempt` starts at 0. */
  make: (attempt: number) => BrowserWindow;
  shown: (w: BrowserWindow) => void;
  /** Two replacements did not help either. */
  giveUp: () => void;
  log: (text: string) => void;
  tickMs?: number;
  /** Ticks without a loaded page before the window is replaced (twice and three times as many for the next ones: a
   * slow computer is not a stuck window). */
  limit?: number;
}

export function guardWindow(o: GuardOptions) {
  const tickMs = o.tickMs ?? 1000, limit = o.limit ?? 20;
  let win: BrowserWindow, attempt = 0, ticks = 0, done = false, timer: NodeJS.Timeout | null = null;
  const t0 = Date.now();
  const stop = () => { if (timer) clearInterval(timer); timer = null; };
  const show = (w: BrowserWindow) => {
    if (done || w !== win || w.isDestroyed()) return;
    done = true; stop();
    w.show();
    o.log(`Window shown after ${((Date.now() - t0) / 1000).toFixed(1)} s${attempt ? ` (attempt ${attempt + 1})` : ''}`);
    o.shown(w);
  };
  const open = () => {
    const w = win = o.make(attempt);
    w.once('ready-to-show', () => show(w));
    // Loaded but nothing painted yet: shown all the same, a moment later.
    w.webContents.once('did-finish-load', () => setTimeout(() => show(w), 3 * tickMs));
    w.webContents.on('render-process-gone', (_e, d) => { if (!done && w === win) { o.log(`The window's page stopped before it was shown (${d.reason})`); replace(); } });
  };
  const replace = () => {
    if (done) return;
    if (attempt >= 2) { done = true; stop(); o.log('The window did not load after 3 attempts'); o.giveUp(); return; }
    const old = win;
    o.log(`The window has not loaded after ${ticks} s: opening it again`);
    attempt++; ticks = 0;
    open();                                             // first the new one: with no window left PixHaven would close
    if (!old.isDestroyed()) old.destroy();
  };
  open();
  timer = setInterval(() => { if (++ticks >= limit * (attempt + 1)) replace(); }, tickMs);
  return {
    /** PixHaven was opened again while it runs. */
    wake(): void {
      if (!done) { if (ticks >= Math.min(limit, 8)) replace(); return; }
      if (win.isDestroyed()) return;
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    },
  };
}
