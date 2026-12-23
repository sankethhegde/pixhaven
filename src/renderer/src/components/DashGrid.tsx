// 1.2.4 (PIX-18): Home's cards on a grid you arrange. While customising, drag a card to move it and its bottom right
// corner to resize it; the others make room. With the keyboard: Tab to a card, arrows move it, Shift + arrows resize it.
// In a narrow window the cards stack in one column (their places are kept for when it is wide again).
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { DashItem } from '@shared/types';
import { DASH_COLS, DASH_GAP, DASH_ROW, dashRows, placeItem } from '@shared/dash-layout';

/** boxed: on the grid it gets a border and padding it does not have in the look's own layout. */
export interface DashCard { id: string; name: string; node: ReactNode; boxed?: boolean }
const PITCH = DASH_ROW + DASH_GAP;
const NARROW = 860;
interface Drag { id: string; mode: 'move' | 'size'; px: number; py: number; base: DashItem[]; dx: number; dy: number }

const scroller = (el: HTMLElement | null): HTMLElement | null => {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return null;
};

export function DashGrid({ cards, layout, editing, onChange }: { cards: DashCard[]; layout: DashItem[]; editing: boolean; onChange: (l: DashItem[]) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<Drag | null>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const read = () => setWidth(el.clientWidth);
    read();
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const col = (width + DASH_GAP) / DASH_COLS;
  const narrow = width > 0 && width < NARROW;
  const rect = (i: DashItem) => ({ left: i.x * col, top: i.y * PITCH, width: i.w * col - DASH_GAP, height: i.h * PITCH - DASH_GAP });

  const start = (e: PointerEvent<HTMLElement>, id: string, mode: Drag['mode']) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.closest<HTMLElement>('[data-dash]')?.focus({ preventScroll: true });
    setDrag({ id, mode, px: e.clientX, py: e.clientY + (scroller(box.current)?.scrollTop ?? 0), base: layout, dx: 0, dy: 0 });
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    if (!drag) return;
    const s = scroller(box.current);
    if (s) {   // near the top or bottom edge the page scrolls along
      const r = s.getBoundingClientRect();
      if (e.clientY > r.bottom - 40) s.scrollTop += 14; else if (e.clientY < r.top + 40) s.scrollTop -= 14;
    }
    const dx = e.clientX - drag.px, dy = e.clientY + (s?.scrollTop ?? 0) - drag.py;
    const was = drag.base.find(i => i.id === drag.id)!;
    const cx = Math.round(dx / col), cy = Math.round(dy / PITCH);
    setDrag({ ...drag, dx, dy });
    const next = placeItem(drag.base, drag.id, drag.mode === 'move' ? { x: was.x + cx, y: was.y + cy } : { w: was.w + cx, h: was.h + cy });
    if (JSON.stringify(next) !== JSON.stringify(layout)) onChange(next);
  };
  const end = () => setDrag(null);

  const onKey = (e: KeyboardEvent<HTMLElement>, it: DashItem) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Escape' && drag) { onChange(drag.base); setDrag(null); return; }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault();
    held.current = it.id;
    if (e.shiftKey) { onChange(placeItem(layout, it.id, { w: it.w + d[0], h: it.h + d[1] })); return; }
    // Up and down go past the next card, however tall it is.
    if (d[0]) { onChange(placeItem(layout, it.id, { x: it.x + d[0], y: it.y })); return; }
    for (let n = 1; n < 80; n++) {
      const next = placeItem(layout, it.id, { x: it.x, y: it.y + d[1] * n });
      const now = next.find(i => i.id === it.id)!;
      if (d[1] < 0 ? now.y < it.y : now.y > it.y) { onChange(next); return; }
      if (it.y + d[1] * n < 0) return;
    }
  };

  // In reading order (Tab, and the single column); not while dragging: moving the element would let go of the pointer.
  const order = [...(drag?.base ?? layout)].sort((a, b) => a.y - b.y || a.x - b.x).map(o => layout.find(i => i.id === o.id) ?? o);
  // A card moved with the keyboard can change its place in that order; it keeps the focus.
  const held = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!held.current) return;
    const el = box.current?.querySelector<HTMLElement>(`[data-dash="${held.current}"]`);
    held.current = null;
    if (el && document.activeElement !== el) el.focus();
    el?.scrollIntoView({ block: 'nearest' });
  }, [layout]);
  return (
    <div ref={box} className={narrow ? 'flex flex-col gap-4' : 'relative'} data-testid="dash-grid" data-editing={editing || undefined} data-narrow={narrow || undefined}
      style={narrow ? undefined : { height: Math.max(0, dashRows(layout) * PITCH - DASH_GAP) }}>
      {width > 0 && order.map(it => {
        const c = cards.find(x => x.id === it.id);
        if (!c) return null;
        const r = rect(it);
        const mine = drag?.id === it.id;
        const b = mine ? rect(drag.base.find(i => i.id === it.id)!) : r;
        // The card in hand follows the pointer; its place on the grid is drawn dashed under it.
        const at = !mine ? r : drag.mode === 'move' ? { ...b, left: b.left + drag.dx, top: b.top + drag.dy }
          : { ...b, width: Math.max(120, b.width + drag.dx), height: Math.max(80, b.height + drag.dy) };
        const canEdit = editing && !narrow;
        return (
          <div key={it.id} className="contents">
            {mine && <div className="absolute rounded-2xl border-2 border-dashed border-accent/70 bg-accent-soft/40" style={r} />}
            <div data-dash={it.id} data-grid={`${it.x},${it.y},${it.w},${it.h}`} style={narrow ? { height: r.height } : at}
              tabIndex={canEdit ? 0 : undefined} role={canEdit ? 'group' : undefined}
              aria-label={canEdit ? `${c.name}. Arrow keys move it, Shift and arrow keys resize it.` : undefined}
              onKeyDown={canEdit ? e => onKey(e, it) : undefined}
              className={`${narrow ? 'relative shrink-0' : 'absolute'} ${mine ? 'z-20 shadow-2xl opacity-90' : editing && !narrow ? 'transition-[left,top,width,height] duration-200' : ''} rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-accent`}>
              <div className="ph-dash h-full" inert={canEdit}>{c.node}</div>
              {canEdit && (
                <>
                  <div className="absolute inset-0 rounded-2xl cursor-grab active:cursor-grabbing touch-none ring-1 ring-accent/60 hover:ring-2 hover:ring-accent" title={`Drag to move ${c.name}`}
                    onPointerDown={e => start(e, it.id, 'move')} onPointerMove={move} onPointerUp={end} onPointerCancel={end} data-dash-move />
                  <div className="absolute right-0 bottom-0 h-7 w-7 cursor-nwse-resize touch-none flex items-end justify-end p-1.5" title={`Drag to resize ${c.name}`}
                    onPointerDown={e => start(e, it.id, 'size')} onPointerMove={move} onPointerUp={end} onPointerCancel={end} data-dash-size>
                    <span className="h-3.5 w-3.5 rounded-br-lg border-r-[3px] border-b-[3px] border-accent" aria-hidden="true" />
                  </div>
                </>
              )}
            </div>
          </div>
        );
      })}
      {editing && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 rounded-full border border-line bg-panel px-4 py-2 text-[13px] shadow-2xl pointer-events-none" role="status" data-testid="dash-hint">
          {narrow ? 'Make the window wider to move and resize the cards.' : 'Drag a card to move it, or its bottom right corner to resize it.'}
        </div>
      )}
    </div>
  );
}
