// 1.2.2 (PIX-4) Dark mode wipe: switching between light and dark grows the new theme in a circle from where you clicked
// (a View Transition). The theme itself changes in the main process (nativeTheme), so it waits for the colour scheme
// to flip before the new picture is taken.
let last = { x: window.innerWidth / 2, y: 0 };
window.addEventListener('pointerdown', e => { last = { x: e.clientX, y: e.clientY }; }, { capture: true, passive: true });

type VT = { startViewTransition?: (cb: () => Promise<void>) => { finished: Promise<void> } };

export async function themeWipe(apply: () => Promise<unknown>): Promise<void> {
  const doc = document as unknown as VT;
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  if (!doc.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { await apply(); return; }
  const { x, y } = last;
  const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const root = document.documentElement.style;
  root.setProperty('--wipe-x', `${x}px`); root.setProperty('--wipe-y', `${y}px`); root.setProperty('--wipe-r', `${r}px`);
  const before = mq.matches;
  let done: Promise<unknown> = Promise.resolve();
  const t = doc.startViewTransition(async () => {
    done = apply();
    await done;
    if (mq.matches === before) await new Promise<void>(res => { const h = setTimeout(res, 450); mq.addEventListener('change', () => { clearTimeout(h); res(); }, { once: true }); });
  });
  await t.finished.catch(() => {});
  await done;
}
