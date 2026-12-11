// 1.2.1: the small player. A video playing on the watch page carries on here when you go to another tab: a box in a
// corner of the window, dragged to any corner (it snaps there) and made bigger or smaller from its inner corner.
// The watch page moves its player into `inner` (the same <video>, so it doesn't stop or reload).
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';

type Corner = 'tl' | 'tr' | 'bl' | 'br';
interface Box { corner: Corner; w: number }
const KEY = 'mini.box';
const GAP = 16;
const MIN_W = 320;

function loadBox(): Box {
  try {
    const b = JSON.parse(localStorage.getItem(KEY) ?? '') as Box;
    if (['tl', 'tr', 'bl', 'br'].includes(b.corner) && b.w >= MIN_W) return b;
  } catch { /* first time */ }
  return { corner: 'br', w: 480 };
}
const saveBox = (b: Box) => { try { localStorage.setItem(KEY, JSON.stringify(b)); } catch { /* private mode */ } };
const maxW = () => Math.max(MIN_W, Math.min(960, Math.round(window.innerWidth * 0.6)));
/** Left corners stay clear of the sidebar. */
const leftEdge = () => (document.querySelector('nav[data-sidebar]')?.getBoundingClientRect().right ?? 0) + GAP;

function cornerAt(c: Corner, w: number, h: number): { x: number; y: number } {
  return {
    x: c[1] === 'l' ? leftEdge() : window.innerWidth - w - GAP,
    y: c[0] === 't' ? GAP : window.innerHeight - h - GAP,
  };
}

export function MiniFrame({ inner, title }: { inner: RefObject<HTMLDivElement | null>; title: string }) {
  const [box, setBox] = useState<Box>(loadBox);
  const [, setSize] = useState(0);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [resizeW, setResizeW] = useState<number | null>(null);
  const start = useRef<{ px: number; py: number; x: number; y: number; w: number; moved: boolean } | null>(null);
  useEffect(() => { const r = () => setSize(n => n + 1); window.addEventListener('resize', r); return () => window.removeEventListener('resize', r); }, []);

  const w = Math.min(resizeW ?? box.w, maxW());
  const h = Math.round((w * 9) / 16);
  const pos = drag ?? cornerAt(box.corner, w, h);

  const down = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('[data-nodrag]')) return;
    start.current = { px: e.clientX, py: e.clientY, x: pos.x, y: pos.y, w, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    const s = start.current;
    if (!s) return;
    const dx = e.clientX - s.px, dy = e.clientY - s.py;
    if (!s.moved && Math.hypot(dx, dy) < 4) return;
    s.moved = true;
    setDrag({ x: Math.max(0, Math.min(window.innerWidth - w, s.x + dx)), y: Math.max(0, Math.min(window.innerHeight - h, s.y + dy)) });
  };
  const up = () => {
    const s = start.current;
    start.current = null;
    if (!s?.moved || !drag) { setDrag(null); return; }
    // Snap to the corner nearest the middle of the box.
    const cx = drag.x + w / 2, cy = drag.y + h / 2;
    const corner = `${cy < window.innerHeight / 2 ? 't' : 'b'}${cx < window.innerWidth / 2 ? 'l' : 'r'}` as Corner;
    const b = { ...box, corner };
    setBox(b); saveBox(b); setDrag(null);
  };

  // The resize grip sits on the corner facing the middle of the window; the opposite corner stays put.
  const right = box.corner[1] === 'r', bottom = box.corner[0] === 'b';
  const rs = useRef<{ px: number; w: number } | null>(null);
  const rDown = (e: RPointerEvent<HTMLDivElement>) => { e.stopPropagation(); rs.current = { px: e.clientX, w }; e.currentTarget.setPointerCapture(e.pointerId); };
  const rMove = (e: RPointerEvent<HTMLDivElement>) => {
    const s = rs.current;
    if (!s) return;
    const dx = e.clientX - s.px;
    setResizeW(Math.max(MIN_W, Math.min(maxW(), Math.round(s.w + (right ? -dx : dx)))));
  };
  const rUp = () => { rs.current = null; if (resizeW !== null) { const b = { ...box, w: resizeW }; setBox(b); saveBox(b); setResizeW(null); } };
  // While resizing, the corner opposite the grip stays where it is.
  const anchored = resizeW !== null ? cornerAt(box.corner, w, h) : pos;

  return createPortal(
    <div role="region" aria-label={`Small player: ${title}`} data-testid="mini-player" data-corner={box.corner}
      className={`fixed z-50 rounded-xl overflow-hidden bg-black shadow-[0_18px_50px_-10px_rgba(0,0,0,.7)] ring-1 ring-white/15 ${drag ? 'cursor-grabbing' : 'cursor-grab'}`}
      style={{ left: anchored.x, top: anchored.y, width: w, height: h, transition: drag || resizeW !== null ? 'none' : 'left .18s ease, top .18s ease' }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div ref={inner} className="absolute inset-0" />
      <div data-nodrag aria-hidden="true" title="Drag to make it bigger or smaller" data-testid="mini-resize"
        className={`absolute z-30 h-3.5 w-3.5 ${bottom ? 'top-0' : 'bottom-0'} ${right ? 'left-0' : 'right-0'} ${(bottom === right) ? 'cursor-nwse-resize' : 'cursor-nesw-resize'}`}
        onPointerDown={rDown} onPointerMove={rMove} onPointerUp={rUp} onPointerCancel={rUp}>
        <span className={`absolute h-2 w-2 border-white/70 ${bottom ? 'top-0.5 border-t-2' : 'bottom-0.5 border-b-2'} ${right ? 'left-0.5 border-l-2' : 'right-0.5 border-r-2'}`} />
      </div>
    </div>,
    document.body,
  );
}
