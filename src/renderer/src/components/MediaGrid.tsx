// Thumbnail grid and detail list for the media library (LIB-05). Only the rows on screen are drawn,
// so a folder of thousands of files scrolls smoothly; it reports what is visible so thumbnails come in that order.
// v2.1: stars and labels on photos too, and a keyboard focus (arrow keys) that is kept in view.
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type MouseEvent } from 'react';
import type { MediaEntry, MediaInfo } from '@shared/types';
import { RAW_EXTENSIONS } from '@shared/types';
import { fmtBytes, fmtClock } from '../api';
import { Icon } from './ui';
import { LabelChip, Stars } from './Tags';
import * as T from '../tags';
import * as P from '../positions';
import { useLite } from '../lite';
import { HOVER_DELAY_MS, HoverPreview } from './HoverPreview';

export const TILE: Record<'s' | 'm' | 'l', number> = { s: 120, m: 168, l: 240 };
const GAP = 10, LABEL = 56, LIST_ROW = 36, OVERSCAN = 2;

interface Props {
  items: MediaEntry[];
  infos: Map<string, MediaInfo>;
  view: 'grid' | 'list';
  size: 's' | 'm' | 'l';
  selected: Set<string>;
  showFolder?: (e: MediaEntry) => string;     // search results: where each file is
  onVisible: (first: number, last: number) => void;
  onClick: (index: number, e: MouseEvent) => void;
  onOpen: (index: number) => void;
  focused?: number | null;                     // keyboard focus (arrow keys)
  onCols?: (cols: number) => void;             // tiles per row, for Up/Down
  resetKey?: string;                           // back to the top when this changes (a new folder or view), not on every edit
  onDragItem?: (index: number, e: DragEvent) => void;   // v1.0.4: drag to a Library tab
  wide?: boolean;                              // 1.1.4: widescreen tiles (the Videos tab), not square
}

const ext = (n: string) => n.slice(n.lastIndexOf('.') + 1).toLowerCase();
/** “Person 2”, “Person 3” and “Mom” */
export const alsoText = (names: string[]) => {
  const q = names.map(n => `“${n}”`);
  return q.length < 2 ? q.join('') : `${q.slice(0, -1).join(', ')} and ${q[q.length - 1]}`;
};
const fmtDate = (ms: number) => ms ? new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';

export function MediaGrid({ items, infos, view, size, selected, showFolder, onVisible, onClick, onOpen, focused = null, onCols, resetKey, onDragItem, wide = false }: Props) {
  const lite = useLite();   // 1.1.2: Light mode can switch the hover preview off
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [height, setHeight] = useState(600);
  const [top, setTop] = useState(0);
  const scrolled = useRef(0);
  const hidden = useRef(false);
  const { label } = T.useTags();
  /** Stars and up to `max` label chips of a photo or video (TAG-03: rate straight from the grid or list). */
  const tagRow = (e: MediaEntry, max: number, small: boolean) => {
    if (e.kind === 'folder') return null;
    const t = T.tagsOf(e.path);
    const chips = (t?.labels ?? []).map(label).filter(Boolean);
    return (
      <div className="flex items-center gap-1 min-w-0" data-tags={e.name}>
        {/* 1.2.0: in the grid, empty stars show only under the mouse or on a selected tile (less clutter) */}
        <span className={small && !(t?.stars) ? 'opacity-0 group-hover:opacity-100 group-aria-selected:opacity-100 focus-within:opacity-100 transition-opacity' : ''}>
          <Stars value={t?.stars ?? 0} size={small ? 11 : 12} onChange={n => void T.setStars([T.ref(e)], n)} label={`Stars for ${e.name}`} />
        </span>
        {chips.slice(0, max).map(l => <LabelChip key={l!.id} label={l!} small />)}
        {chips.length > max && <span className="text-[10px] text-muted">+{chips.length - max}</span>}
      </div>
    );
  };

  useLayoutEffect(() => {
    const el = box.current!;
    // Hidden (another page or Library tab, display: none) the box has no size and loses its scroll position: keep the
    // layout as it was, and when shown again put the scroll position back (the tiles drawn follow it).
    const ro = new ResizeObserver(() => {
      if (!el.clientWidth || !el.clientHeight) { hidden.current = true; return; }
      setWidth(el.clientWidth); setHeight(el.clientHeight);
      if (!hidden.current) return;
      hidden.current = false;
      if (Math.abs(el.scrollTop - scrolled.current) > 1) el.scrollTop = scrolled.current;
      setTop(el.scrollTop);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // New folder or search: back to the top.
  useEffect(() => { if (box.current) box.current.scrollTop = 0; scrolled.current = 0; setTop(0); }, [resetKey ?? items]);

  const tile = wide ? Math.round(TILE[size] * 1.4) : TILE[size];
  const thumbW = tile - 12, thumbH = wide ? Math.round((thumbW * 9) / 16) : thumbW;
  const cols = view === 'grid' ? Math.max(1, Math.floor((width - 16 + GAP) / (tile + GAP))) : 1;
  const rowH = view === 'grid' ? thumbH + 12 + LABEL + GAP : LIST_ROW;
  const left = Math.max(8, Math.floor((width - (cols * tile + (cols - 1) * GAP)) / 2));   // centre the columns
  const rows = Math.ceil(items.length / cols);
  const firstRow = Math.max(0, Math.floor(top / rowH) - OVERSCAN);
  const lastRow = Math.min(rows - 1, Math.ceil((top + height) / rowH) + OVERSCAN);
  const first = firstRow * cols, last = Math.min(items.length - 1, (lastRow + 1) * cols - 1);

  useEffect(() => { onCols?.(cols); }, [cols, onCols]);
  // The focused tile stays in view.
  useEffect(() => {
    const el = box.current;
    if (focused === null || !el || focused >= items.length) return;
    const y = 8 + Math.floor(focused / cols) * rowH;
    if (y < el.scrollTop) el.scrollTop = y - 8;
    else if (y + rowH > el.scrollTop + el.clientHeight) el.scrollTop = y + rowH - el.clientHeight + 8;
  }, [focused, cols, rowH, items.length]);

  useEffect(() => {
    const t = setTimeout(() => {
      onVisible(first, last);
      P.want(items.slice(first, last + 1).filter(e => e.kind === 'video').map(e => e.path));   // 1.0.8: the watched line
    }, 80);   // settle while scrolling fast
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first, last, items]);
  P.usePositions();
  useEffect(() => { void P.loadWatched(); }, []);   // 1.1.4: the Watched badge
  // 1.0.8: resting on a video thumbnail plays it there (after HOVER_DELAY_MS).
  const [hovered, setHovered] = useState<string | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverOn = (p: string) => { if (hoverTimer.current) clearTimeout(hoverTimer.current); hoverTimer.current = setTimeout(() => setHovered(p), HOVER_DELAY_MS); };
  const hoverOff = () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); hoverTimer.current = null; setHovered(null); };
  useEffect(() => hoverOff, [items]);   // a new folder: nothing keeps playing

  const cells = [];
  for (let i = first; i <= last && i >= 0; i++) {
    const e = items[i];
    const info = infos.get(e.path);
    const sel = selected.has(e.path);
    const foc = focused === i;
    const common = {
      'data-path': e.path, role: 'option', 'aria-selected': sel, 'data-focused': foc || undefined, title: showFolder ? `${e.name}\n${showFolder(e)}` : e.name,
      onClick: (ev: MouseEvent) => onClick(i, ev), onDoubleClick: () => onOpen(i),
      ...(onDragItem ? { draggable: true, onDragStart: (ev: DragEvent) => onDragItem(i, ev) } : {}),
    };
    if (view === 'grid') {
      const r = Math.floor(i / cols), c = i % cols;
      cells.push(
        <div key={e.path} {...common} className={`group absolute rounded-xl p-1.5 cursor-default ${sel ? 'bg-accent-soft ring-2 ring-accent' : 'hover:bg-panel-2'} ${foc ? 'outline-2 outline-dashed outline-offset-2 outline-accent' : ''}`}
          style={{ left: left + c * (tile + GAP), top: 8 + r * rowH, width: tile, height: thumbH + 12 + LABEL }}>
          <div className="relative" {...(e.kind === 'video' && !(e as { offline?: boolean }).offline && !lite.off('hover') ? { onMouseEnter: () => hoverOn(e.path), onMouseLeave: hoverOff } : {})}>
            <Thumb entry={e} info={info} px={thumbW} h={thumbH} offline={(e as { offline?: boolean }).offline} />
            {hovered === e.path && <HoverPreview path={e.path} />}
            {e.kind === 'video' && P.watched(e.path) !== null && (
              <div className="absolute left-0 right-0 bottom-0 h-1 rounded-b-lg overflow-hidden bg-white/25 pointer-events-none" data-watched={Math.round(P.watched(e.path)! * 100)}>
                <div className="h-full bg-[#ff2d2d]" style={{ width: `${P.watched(e.path)! * 100}%` }} />
              </div>
            )}
            {e.taggedFrom && <span className="absolute left-1 top-1 max-w-[85%] truncate rounded bg-black/65 text-white text-[10px] px-1.5 py-0.5" data-testid="tagged-badge"
              title={`Group photo: kept in “${e.taggedFrom}”, shown here too.`}>Kept in · {e.taggedFrom}</span>}
            {e.alsoIn?.length ? <span className="absolute left-1 bottom-1 max-w-[85%] truncate rounded bg-accent/85 text-accent-fg text-[10px] px-1.5 py-0.5" data-testid="alsoin-badge"
              title={`Group photo kept here, also shown in ${alsoText(e.alsoIn)}.`}>Also in · {e.alsoIn.length === 1 ? e.alsoIn[0] : `${e.alsoIn.length} folders`}</span> : null}
            {e.kind === 'video' && P.isWatched(e.path) && <span className="absolute right-1 top-1 rounded-full bg-black/70 text-white text-[10px] pl-1 pr-1.5 py-0.5 flex items-center gap-0.5" data-testid="watched-badge" title="Watched to the end"><Icon name="check" size={10} />Watched</span>}
            {e.copies?.length ? <span className="absolute left-1 top-1 rounded bg-black/65 text-white text-[10px] px-1.5 py-0.5" data-testid="copies-badge"
              title={`The same video is in ${e.copies.length + 1} places:\n${[e.path, ...e.copies].join('\n')}`}>{e.copies.length + 1} copies</span> : null}
            {e.hidden && <span className="absolute right-1 top-1 rounded bg-black/65 text-white text-[10px] px-1.5 py-0.5 flex items-center gap-1" data-testid="hidden-badge"
              title="Hidden: shown only while hidden items are unlocked"><Icon name="eyeOff" size={11} />Hidden</span>}
          </div>
          <div className="mt-1 text-xs leading-tight line-clamp-1 break-all text-center px-0.5">{e.name}</div>
          <div className="mt-1 flex justify-center overflow-hidden">{tagRow(e, size === 's' ? 0 : size === 'm' ? 1 : 2, true)}</div>
        </div>,
      );
    } else {
      cells.push(
        <div key={e.path} {...common} className={`absolute left-0 right-0 flex items-center gap-3 px-3 text-sm border-b border-line ${sel ? 'bg-accent-soft' : 'hover:bg-panel-2'} ${foc ? 'outline-2 outline-dashed -outline-offset-2 outline-accent' : ''}`}
          style={{ top: i * LIST_ROW, height: LIST_ROW }}>
          <div className="w-7 h-7 shrink-0"><Thumb entry={e} info={info} px={28} small /></div>
          <div className="flex-1 min-w-0 truncate">{e.name}{showFolder && <span className="text-muted text-xs ml-2">{showFolder(e)}</span>}
            {e.taggedFrom && <span className="text-muted text-xs ml-2">group photo, kept in “{e.taggedFrom}”</span>}
            {e.alsoIn?.length ? <span className="text-muted text-xs ml-2">group photo, also in {alsoText(e.alsoIn)}</span> : null}
            {e.kind === 'video' && P.isWatched(e.path) ? <span className="text-muted text-xs ml-2" data-testid="watched-badge">✓ Watched</span> : null}
            {e.copies?.length ? <span className="text-muted text-xs ml-2" data-testid="copies-badge">{e.copies.length + 1} copies</span> : null}</div>
          <div className="w-16 text-xs text-muted">{e.kind === 'folder' ? 'Folder' : ext(e.name).toUpperCase()}</div>
          <div className="w-20 text-xs text-muted text-right">{e.kind === 'folder' ? '' : fmtBytes(e.size)}</div>
          <div className="w-40 text-xs text-muted">{fmtDate(e.mtime)}</div>
          <div className="w-16 text-xs text-muted text-right">{info?.duration ? fmtClock(info.duration) : ''}</div>
          <div className="w-24 text-xs text-muted text-right">{info?.width ? `${info.width}×${info.height}` : ''}</div>
          <div className="w-52 overflow-hidden">{tagRow(e, 2, false)}</div>
        </div>,
      );
    }
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {view === 'list' && (
        <div className="flex items-center gap-3 px-3 h-8 text-[11px] font-semibold text-muted border-b border-line shrink-0 pr-5">
          <div className="w-7" /><div className="flex-1">Name</div><div className="w-16">Type</div><div className="w-20 text-right">Size</div>
          <div className="w-40">Date modified</div><div className="w-16 text-right">Length</div><div className="w-24 text-right">Resolution</div><div className="w-52">Stars · labels</div>
        </div>
      )}
      <div ref={box} className="flex-1 min-h-0 overflow-y-auto relative" role="listbox" aria-multiselectable="true" aria-label="Photos and videos"
        onScroll={e => { const el = e.target as HTMLDivElement; if (!el.clientHeight) return; scrolled.current = el.scrollTop; setTop(el.scrollTop); }}>
        <div style={{ height: rows * rowH + 16 }} className="relative">{cells}</div>
      </div>
    </div>
  );
}

function Thumb({ entry, info, px, h, small, offline }: { entry: MediaEntry; info?: MediaInfo; px: number; h?: number; small?: boolean; offline?: boolean }) {
  const ht = h ?? px;
  if (entry.kind === 'folder') {
    return <div className="flex items-center justify-center text-accent" style={{ width: px, height: ht }}><Icon name="folder" size={small ? 18 : Math.min(px, ht) * 0.55} /></div>;
  }
  const raw = RAW_EXTENSIONS.includes(ext(entry.name));
  return (
    <div className={`relative rounded-lg overflow-hidden ${ht !== px && info?.thumb ? 'bg-black' : 'bg-panel-2'} flex items-center justify-center ${offline ? 'opacity-40' : ''}`} style={{ width: px, height: ht }}>
      {info?.thumb ? (
        <img src={info.thumb} alt="" className="max-w-full max-h-full object-contain" draggable={false} loading="lazy" />
      ) : (
        <div className="flex flex-col items-center gap-1 text-muted" title={info?.error}>
          <Icon name={entry.kind === 'video' ? 'video' : 'image'} size={small ? 14 : 26} />
          {!small && <span className="text-[10px]">{info?.error ? 'No preview' : ext(entry.name).toUpperCase()}</span>}
        </div>
      )}
      {!small && entry.kind === 'video' && (
        <span className="absolute bottom-1 right-1 flex items-center gap-0.5 rounded bg-black/70 text-white text-[10px] px-1 h-4">
          <Icon name="play" size={9} />{info?.duration ? fmtClock(info.duration) : ''}
        </span>
      )}
      {!small && offline && <span className="absolute top-1 right-1 rounded bg-black/80 text-white text-[9px] font-semibold px-1 h-4 leading-4">OFFLINE</span>}
      {!small && raw && <span className="absolute top-1 left-1 rounded bg-black/70 text-white text-[9px] font-semibold px-1 h-4 leading-4">RAW</span>}
    </div>
  );
}
