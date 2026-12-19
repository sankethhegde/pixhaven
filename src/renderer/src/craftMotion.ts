// 1.2.2 (PIX-4) Velocity tilt: anything marked data-tilt leans with the speed of the mouse moving over it, then settles.
// One listener for the whole app (cheap: it only touches the tile under the mouse).
const MAX = 9;   // degrees
let current: HTMLElement | null = null;
let settle = 0;
let last: { x: number; y: number; t: number } | null = null;

function reset(el: HTMLElement | null) { if (el) { el.style.removeProperty('--tilt-x'); el.style.removeProperty('--tilt-y'); } }

window.addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const el = (e.target as HTMLElement | null)?.closest?.('[data-tilt]') as HTMLElement | null;
  if (el !== current) { reset(current); current = el; }
  const prev = last;
  last = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  if (!el || !prev) return;
  // Speed in px per 16 ms (one frame), from where the mouse was last time.
  const dt = Math.max(8, Math.min(100, e.timeStamp - prev.t)) / 16;
  const vx = (e.clientX - prev.x) / dt, vy = (e.clientY - prev.y) / dt;
  const clamp = (v: number) => Math.round(Math.max(-MAX, Math.min(MAX, v)) * 10) / 10;
  el.style.setProperty('--tilt-y', `${clamp(vx * 0.6)}deg`);
  el.style.setProperty('--tilt-x', `${clamp(-vy * 0.6)}deg`);
  clearTimeout(settle);
  settle = window.setTimeout(() => reset(el), 90);
}, { passive: true });
window.addEventListener('pointerleave', () => { reset(current); current = null; });
