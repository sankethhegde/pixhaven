// 1.2.2 (PIX-4): small crafted interactions, used across the app.
//   HoldButton      Hold to confirm: press and hold; a fill runs across, and it fires when full (keyboard: Enter fires).
//   ProgressButton  Button to progress: the button itself becomes the progress bar of what it started.
//   Odometer        Number odometer: digits roll to a new value.
//   Skeleton        Skeleton handoff: a shimmering stand-in that cross-fades into the real content.
//   SwipeRow        Swipe actions: drag a row sideways to show an action; drag far to run it.
//   Collapse        Delete collapse: an item folds away (height, then gone) before it leaves the list.
//   SearchExpand    Search expand: a search icon that opens into a field.
//   Toggle squash, tap pill glide, origin-aware menus, velocity tilt and the dark mode wipe live in ui.tsx,
//   craft.css and themeWipe.ts.
import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------- Hold to confirm ----------------
export function HoldButton({ onConfirm, ms = 900, children, className = '', holdLabel = 'Hold to confirm', ...rest }:
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & { onConfirm: () => void; ms?: number; holdLabel?: string }) {
  const [p, setP] = useState(0);
  const raf = useRef(0);
  const start = useRef(0);
  const fired = useRef(false);
  const stop = () => { cancelAnimationFrame(raf.current); start.current = 0; setP(0); };
  const down = () => {
    fired.current = false;
    start.current = performance.now();
    const tick = () => {
      const v = Math.min(1, (performance.now() - start.current) / ms);
      setP(v);
      if (v >= 1) { fired.current = true; stop(); onConfirm(); return; }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return (
    <button type="button" {...rest} data-hold={p > 0 || undefined} title={rest.title ?? holdLabel}
      className={`ph-hold relative overflow-hidden ${className}`}
      onPointerDown={e => { if (e.button === 0) down(); }} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
      // A click from the keyboard (or a script) has detail 0: it confirms at once. A mouse click must be held.
      onClick={e => { if (e.detail === 0 && !fired.current) onConfirm(); }}>
      <span aria-hidden="true" className="ph-hold-fill absolute inset-y-0 left-0 bg-current opacity-15 pointer-events-none" style={{ width: `${p * 100}%` }} />
      <span className="relative">{children}</span>
    </button>
  );
}

// ---------------- Button to progress ----------------
/** While `progress` is a number (0–1) the button is a progress bar; the label stays its text (the % is drawn by CSS). */
export function ProgressButton({ progress, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { progress: number | null }) {
  const on = progress !== null;
  const pct = on ? Math.round(Math.max(0, Math.min(1, progress)) * 100) : 0;
  return (
    <button type="button" {...rest} data-progress={on ? `${pct}%` : undefined} aria-valuenow={on ? pct : undefined}
      className={`ph-progress-btn relative overflow-hidden ${on ? 'is-progress' : ''} ${className}`}>
      {on && <span aria-hidden="true" className="ph-progress-fill absolute inset-y-0 left-0 bg-accent/30 transition-[width] duration-300" style={{ width: `${pct}%` }} />}
      <span className="relative inline-flex items-center gap-2">{children}</span>
    </button>
  );
}

// ---------------- Number odometer ----------------
/** Rolls each digit of `value` (a formatted number like "68,214" or "15.7 MB") to its place. */
export function Odometer({ value, className = '' }: { value: string; className?: string }) {
  const [shown, setShown] = useState(() => (reduced() ? value : value.replace(/\d/g, '0')));
  useEffect(() => { const t = requestAnimationFrame(() => setShown(value)); return () => cancelAnimationFrame(t); }, [value]);
  const chars = shown.split('');
  // The digits and signs are drawn by CSS (::before), so the text of the element is just the value itself.
  return (
    <span className={`ph-odometer relative inline-flex ${className}`}>
      {chars.map((c, i) => /\d/.test(c)
        ? <span key={chars.length - i} className="ph-odo-digit" aria-hidden="true"><span style={{ transform: `translateY(-${Number(c) * 10}%)` }} /></span>
        : <span key={`${chars.length - i}${c}`} className="ph-odo-char" data-c={c} aria-hidden="true" />)}
      <span className="sr-only">{value}</span>
    </span>
  );
}

// ---------------- Skeleton handoff ----------------
/** Shows a shimmering block until `ready`, then hands off to the children with a soft fade and un-blur. */
export function Skeleton({ ready, children, className = 'h-7 w-20', rounded = 'rounded-md' }: { ready: boolean; children: ReactNode; className?: string; rounded?: string }) {
  if (!ready) return <span className={`ph-skeleton inline-block align-middle ${rounded} ${className}`} aria-hidden="true" data-skeleton />;
  return <span className="ph-handoff">{children}</span>;
}

// ---------------- Swipe actions ----------------
export function SwipeRow({ children, action, onAction, className = '', tone = 'accent' }: {
  children: ReactNode; action: ReactNode; onAction: () => void; className?: string; tone?: 'accent' | 'danger';
}) {
  const [dx, setDx] = useState(0);
  const [drag, setDrag] = useState(false);
  const s = useRef<{ x: number; y: number; moved: boolean; id: number } | null>(null);
  const dragged = useRef(false);   // the click the browser sends after a drag is not a tap
  const REVEAL = 88, RUN = 170;
  const end = () => {
    const was = s.current; s.current = null; setDrag(false);
    if (!was?.moved) return;
    dragged.current = true;
    if (-dx > RUN) { setDx(0); onAction(); }
    else setDx(-dx > REVEAL / 2 ? -REVEAL : 0);
  };
  return (
    <div className={`ph-swipe relative overflow-hidden ${className}`} data-swiped={dx !== 0 || undefined}>
      {dx !== 0 && <button type="button" onClick={() => { setDx(0); onAction(); }}
        className={`absolute inset-y-0 right-0 flex items-center justify-center text-xs font-semibold px-3 ${tone === 'danger' ? 'bg-danger text-white' : 'bg-accent text-accent-fg'}`}
        style={{ width: Math.max(REVEAL, -dx) }} data-swipe-action>{action}</button>}
      <div className="relative bg-inherit" style={{ transform: `translateX(${dx}px)`, transition: drag ? 'none' : 'transform .28s cubic-bezier(.2,.9,.3,1.2)', touchAction: 'pan-y' }}
        onPointerDown={e => { if (e.button !== 0) return; s.current = { x: e.clientX - dx, y: e.clientY, moved: false, id: e.pointerId }; }}
        onPointerMove={e => {
          const st = s.current; if (!st) return;
          const nx = e.clientX - st.x;
          if (!st.moved) { if (Math.abs(nx - dx) < 8 || Math.abs(e.clientY - st.y) > Math.abs(nx - dx)) return; st.moved = true; setDrag(true); try { e.currentTarget.setPointerCapture(st.id); } catch { /* gone */ } }
          setDx(Math.max(-RUN - 40, Math.min(0, nx)));
        }}
        onPointerUp={end} onPointerCancel={end}
        onClickCapture={e => {
          if (dragged.current) { dragged.current = false; e.stopPropagation(); e.preventDefault(); return; }
          if (dx !== 0) { e.stopPropagation(); e.preventDefault(); setDx(0); }   // a tap on an open row closes it
        }}>
        {children}
      </div>
    </div>
  );
}

// ---------------- Delete collapse ----------------
/** Wraps an item that may be leaving: when `leaving` turns true it folds away, then calls onGone. */
export function Collapse({ leaving, onGone, children, axis = 'y', className = '' }: { leaving: boolean; onGone: () => void; children: ReactNode; axis?: 'x' | 'y'; className?: string }) {
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const n = el.current;
    if (!leaving || !n) return;
    if (reduced()) { onGone(); return; }
    const size = axis === 'y' ? n.offsetHeight : n.offsetWidth;
    const prop = axis === 'y' ? 'height' : 'width';
    const a = n.animate([
      { [prop]: `${size}px`, opacity: 1, transform: 'scale(1)', filter: 'blur(0)' },
      { [prop]: `${size}px`, opacity: 0, transform: 'scale(.92)', filter: 'blur(2px)', offset: 0.45 },
      { [prop]: '0px', opacity: 0, transform: 'scale(.92)', marginLeft: 0, marginRight: 0, marginTop: 0, marginBottom: 0 },
    ], { duration: 360, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
    a.onfinish = () => onGone();
    return () => a.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);
  return <div ref={el} className={`${axis === 'x' ? 'shrink-0' : ''} ${className}`} data-leaving={leaving || undefined} style={{ overflow: leaving ? 'hidden' : undefined }}>{children}</div>;
}

// ---------------- Search expand ----------------
/** A search icon that opens into a field on click or focus; stays open while it has text. */
export function SearchExpand({ value, onChange, label, placeholder, width = 256, onKeyDown, inputRef }: {
  value: string; onChange: (v: string) => void; label: string; placeholder: string; width?: number;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void; inputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const own = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? own;
  const [focus, setFocus] = useState(false);
  const open = focus || value.length > 0;
  return (
    <div className="ph-search relative h-8 transition-[width] duration-300 ease-[cubic-bezier(.2,.9,.3,1.15)]" style={{ width: open ? width : 32 }} data-open={open || undefined}>
      <button type="button" tabIndex={-1} aria-hidden="true" onMouseDown={e => { e.preventDefault(); ref.current?.focus(); }}
        className={`absolute left-0 top-0 h-8 w-8 flex items-center justify-center rounded-lg text-muted hover:text-fg ${open ? '' : 'bg-panel-2 border border-line'}`}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      </button>
      <input ref={ref} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={label}
        onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} onKeyDown={onKeyDown}
        className={`w-full h-8 rounded-lg bg-panel-2 border border-line pl-8 pr-2 text-sm outline-none focus:border-accent transition-opacity ${open ? 'opacity-100' : 'opacity-0 cursor-pointer'}`} />
    </div>
  );
}
