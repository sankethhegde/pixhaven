// 1.2.4 (PIX-18): where Home's cards go. A grid of 12 columns; cards never overlap and always move up into free space,
// so moving or resizing one makes the others flow around it. Pure functions (tested in tests/dash-layout.test.mjs).
import type { DashItem } from './types';

export const DASH_COLS = 12;
export const DASH_ROW = 24;    // px
export const DASH_GAP = 16;    // px, between cards both ways
export const DASH_MIN_W = 3;
export const DASH_MIN_H = 4;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const overlaps = (a: DashItem, b: DashItem) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const byPlace = (a: DashItem, b: DashItem) => a.y - b.y || a.x - b.x;

/** Puts the cards down in this order: each as high as it can go, below whatever is in its way. */
function settle(order: DashItem[]): DashItem[] {
  const placed: DashItem[] = [];
  for (const o of order) {
    const it = { ...o };
    const free = () => !placed.some(p => overlaps(p, it));
    while (!free()) it.y++;
    while (it.y > 0) { it.y--; if (!free()) { it.y++; break; } }
    placed.push(it);
  }
  return placed;
}

/** Saved cards made usable: known ones once each, inside the grid, not overlapping; new cards go at the end. */
export function tidyLayout(items: DashItem[], ids: string[]): DashItem[] {
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  const out: DashItem[] = [];
  for (const i of Array.isArray(items) ? items : []) {
    if (!i || !ids.includes(i.id) || out.some(o => o.id === i.id) || ![i.x, i.y, i.w, i.h].every(ok)) continue;
    const w = clamp(Math.round(i.w), DASH_MIN_W, DASH_COLS);
    out.push({ id: i.id, w, h: clamp(Math.round(i.h), DASH_MIN_H, 60), x: clamp(Math.round(i.x), 0, DASH_COLS - w), y: clamp(Math.round(i.y), 0, 1000) });
  }
  let end = Math.max(0, ...out.map(o => o.y + o.h));
  for (const id of ids) if (!out.some(o => o.id === id)) { out.push({ id, x: 0, y: end, w: 6, h: 8 }); end += 8; }
  return settle(out.sort(byPlace));
}

/** The cards after one is moved (x, y) or resized (w, h). */
export function placeItem(items: DashItem[], id: string, to: Partial<Omit<DashItem, 'id'>>): DashItem[] {
  const was = items.find(i => i.id === id);
  if (!was) return items;
  const resizing = to.w !== undefined || to.h !== undefined;
  const x0 = to.x ?? was.x;
  const w = clamp(to.w ?? was.w, DASH_MIN_W, resizing ? DASH_COLS - was.x : DASH_COLS);
  const it: DashItem = { id, w, h: clamp(to.h ?? was.h, DASH_MIN_H, 60), x: clamp(x0, 0, DASH_COLS - w), y: Math.max(0, to.y ?? was.y) };
  const others = items.filter(i => i.id !== id).map(i => ({ ...i })).sort(byPlace);
  if (!resizing) {
    // Mostly over a card that fits where this one was: the two trade places.
    const over = others.find(o => {
      const ox = Math.min(o.x + o.w, it.x + it.w) - Math.max(o.x, it.x), oy = Math.min(o.y + o.h, it.y + it.h) - Math.max(o.y, it.y);
      return Math.abs(it.x - o.x) < o.w / 2 && ox >= o.w / 2 && oy >= o.h / 2 && o.w <= was.w && o.h <= was.h && !overlaps({ ...o, x: was.x, y: was.y }, { ...it, x: o.x, y: o.y });
    });
    if (over && over.x + it.w <= DASH_COLS) { it.x = over.x; it.y = over.y; over.x = was.x; over.y = was.y; return settle([...others, it].sort(byPlace)); }
  }
  // It goes before the first card in its way whose middle it has passed (with its top edge going up, its bottom going down).
  const edge = it.y > was.y ? it.y + it.h : it.y;
  const inWay = (o: DashItem) => o.x < it.x + it.w && it.x < o.x + o.w;
  const at = others.findIndex(o => inWay(o) && o.y + o.h / 2 > edge);
  others.splice(at < 0 ? others.length : at, 0, it);
  return settle(others);
}

export const dashRows = (items: DashItem[]) => Math.max(0, ...items.map(i => i.y + i.h));
/** A size in px as grid rows, rounded up so nothing is cut off. */
export const toRows = (px: number) => Math.max(DASH_MIN_H, Math.ceil((px + DASH_GAP - 1) / (DASH_ROW + DASH_GAP)));
/** Where cards measured on screen go on the grid (px from the grid's top left corner). */
export function fromRects(rects: { id: string; left: number; top: number; width: number; height: number }[], width: number): DashItem[] {
  const col = (width + DASH_GAP) / DASH_COLS;
  const items = rects.map(r => {
    const x = clamp(Math.round(r.left / col), 0, DASH_COLS - DASH_MIN_W);
    const right = clamp(Math.round((r.left + r.width + DASH_GAP) / col), x + DASH_MIN_W, DASH_COLS);
    return { id: r.id, x, w: right - x, y: Math.max(0, Math.round(r.top / (DASH_ROW + DASH_GAP))), h: toRows(r.height) };
  });
  return settle(items.sort(byPlace));
}
