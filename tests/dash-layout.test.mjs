// 1.2.4 (PIX-18): Home's card grid: moving, trading places, resizing, saved layouts made usable. Never an overlap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './helper.mjs';
const { placeItem, tidyLayout, fromRects, overlaps } = await load('../shared/dash-layout');

const base = [
  { id: 'a', x: 0, y: 0, w: 4, h: 6 }, { id: 'b', x: 4, y: 0, w: 4, h: 6 }, { id: 'c', x: 8, y: 0, w: 4, h: 6 },
  { id: 'd', x: 0, y: 6, w: 6, h: 8 }, { id: 'e', x: 6, y: 6, w: 6, h: 8 },
];
const at = (l, id) => { const { x, y, w, h } = l.find(i => i.id === id); return [x, y, w, h]; };
const sound = l => {
  for (const a of l) { assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= 12, JSON.stringify(a)); for (const b of l) if (a !== b) assert.ok(!overlaps(a, b), `${a.id} over ${b.id}`); }
};

test('dropping a card on one of the same size trades places', () => {
  const l = placeItem(base, 'a', { x: 8, y: 0 });
  sound(l); assert.deepEqual(at(l, 'a'), [8, 0, 4, 6]); assert.deepEqual(at(l, 'c'), [0, 0, 4, 6]); assert.deepEqual(at(l, 'b'), at(base, 'b'));
});
test('a card dragged to the top goes above the others; to the bottom, below', () => {
  const up = placeItem(base, 'd', { x: 0, y: 0 });
  sound(up); assert.equal(at(up, 'd')[1], 0); assert.ok(at(up, 'a')[1] >= 8);
  const down = placeItem(base, 'a', { x: 0, y: 12 });
  sound(down); assert.ok(at(down, 'a')[1] > at(down, 'd')[1]);
});
test('resizing pushes the neighbours down, and stays inside the grid', () => {
  const l = placeItem(base, 'a', { w: 8, h: 6 });
  sound(l); assert.deepEqual(at(l, 'a'), [0, 0, 8, 6]); assert.ok(at(l, 'b')[1] >= 6);
  const wide = placeItem(base, 'c', { w: 99, h: 1 });
  sound(wide); assert.deepEqual(at(wide, 'c'), [8, 0, 4, 4]);
});
test('no card is lost or overlapped by any move or size', () => {
  for (const it of base) for (let x = 0; x < 12; x += 2) for (let y = 0; y < 18; y += 3) { const l = placeItem(base, it.id, { x, y }); assert.equal(l.length, 5); sound(l); }
  for (const it of base) for (let w = 1; w < 14; w += 2) for (let h = 1; h < 20; h += 4) { const l = placeItem(base, it.id, { w, h }); assert.equal(l.length, 5); sound(l); }
});
test('saved layouts: broken, unknown and repeated cards are dropped, new cards are added', () => {
  const l = tidyLayout([{ id: 'a', x: 50, y: -3, w: 40, h: 1 }, { id: 'zz', x: 0, y: 0, w: 4, h: 4 }, { id: 'b', x: 0, y: 0, w: null, h: 4 }, { id: 'a', x: 0, y: 0, w: 4, h: 4 }], ['a', 'b']);
  sound(l); assert.deepEqual(l.map(i => i.id).sort(), ['a', 'b']); assert.deepEqual(at(l, 'a'), [0, 0, 12, 4]);
  sound(tidyLayout('nonsense', ['a']));
});
test('cards measured on screen land where they were', () => {
  const l = fromRects([{ id: 'a', left: 0, top: 0, width: 392, height: 224 }, { id: 'b', left: 408, top: 0, width: 800, height: 224 }], 1208);
  sound(l); assert.deepEqual(at(l, 'a'), [0, 0, 4, 6]); assert.deepEqual(at(l, 'b'), [4, 0, 8, 6]);
});
