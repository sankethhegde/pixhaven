// 1.2.7 (PIX-24) Photos → "Check for mix-ups": groups of photos that look like someone else inside a person's folder,
// and people who look like another one (often a few photos from the side). Nothing is ticked and nothing moves until the
// user says so; "Not a mix-up" is remembered; the last move can be undone.
import { useCallback, useEffect, useState } from 'react';
import type { MixCheck as Check, MixFinding } from '@shared/types';
import { api, errorText } from '../api';
import { Button, Icon, Notice } from './ui';

const plural = (n: number, w: string) => `${n.toLocaleString()} ${n === 1 ? w : `${w}s`}`;
const PAGE = 40;

/** `person`: only that person's folder, in detail against the others (1.2.8, PIX-26). */
export function MixCheck({ folderId, person, onChanged, onClose }: { folderId: number; person?: { id: number; label: string } | null; onChanged: (note: string) => void; onClose: () => void }) {
  const [check, setCheck] = useState<Check | null>(null);
  const [on, setOn] = useState<Set<string>>(new Set());
  const [own, setOwn] = useState<Set<string>>(new Set());       // matched, but wanted in a folder of their own
  const [busy, setBusy] = useState<'move' | 'undo' | null>(null);
  const [p, setP] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);

  useEffect(() => api.onMixProgress(setP), []);
  const load = useCallback(async () => {
    setCheck(null); setP(null); setOn(new Set()); setShown(PAGE);
    try { setCheck(await api.photos.mixups(folderId, person?.id)); } catch (e) { setError(errorText(e)); }
  }, [folderId, person?.id]);
  useEffect(() => { void load(); }, [load]);

  const list = check?.findings ?? [];
  const picked = list.filter(f => on.has(f.key));
  const count = picked.reduce((n, f) => n + f.imageIds.length, 0);
  const flip = (set: Set<string>, k: string) => { const s = new Set(set); if (!s.delete(k)) s.add(k); return s; };
  const move = async (undo: boolean) => {
    setBusy(undo ? 'undo' : 'move'); setError(null); setP(null);
    try {
      const r = await api.photos.mixMove(folderId, undo ? null : picked.map(f => ({ personId: f.personId, toId: own.has(f.key) ? null : f.toId, imageIds: f.imageIds })));
      onChanged(`${undo ? 'Put back' : 'Moved'} ${plural(r.moved, 'photo')}${r.skipped.length ? `; ${plural(r.skipped.length, 'photo')} could not be (${r.skipped[0].reason})` : ''}.`);
      await load();
    } catch (e) { setError(errorText(e)); } finally { setBusy(null); }
  };
  const dismiss = (f: MixFinding) => {
    void api.photos.mixDismiss(f.key);
    setCheck(c => c && { ...c, findings: c.findings.filter(x => x.key !== f.key) });
    setOn(s => { const n = new Set(s); n.delete(f.key); return n; });
  };
  const pct = p && p.total ? ` ${Math.round((p.done / p.total) * 100)}%` : '';
  const section = (kind: MixFinding['kind'], title: string, hint: string) => {
    const all = list.filter(f => f.kind === kind);
    if (!all.length) return null;
    const every = all.every(f => on.has(f.key));
    return (
      <section className="space-y-2" data-mix-section={kind}>
        <div className="flex items-baseline gap-3">
          <h3 className="text-sm font-semibold">{title} ({all.length})</h3>
          <span className="text-xs text-muted flex-1">{hint}</span>
          <button className="text-xs text-accent hover:underline shrink-0" disabled={!!busy} onClick={() => setOn(s => { const n = new Set(s); for (const f of all) if (every) n.delete(f.key); else n.add(f.key); return n; })}>{every ? 'Untick all' : 'Tick all'}</button>
        </div>
        {all.slice(0, shown).map(f => (
          <div key={f.key} className={`flex items-center gap-3 rounded-xl border p-3 ${on.has(f.key) ? 'border-accent bg-accent-soft/40' : 'border-line'}`} data-mix={f.key}>
            <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
              <input type="checkbox" checked={on.has(f.key)} disabled={!!busy} onChange={() => setOn(s => flip(s, f.key))} aria-label={`${f.label}: ${plural(f.imageIds.length, 'photo')}`} />
              <Faces urls={f.faceUrls} />
              <Icon name="chevron" size={14} className="text-muted shrink-0" />
              <Faces urls={f.otherFaceUrls} dim />
              <span className="min-w-0 text-sm">
                {kind === 'split'
                  ? <><b>{plural(f.imageIds.length, 'photo')}</b> in <b>{f.label}</b> look like someone else{f.toLabel && !own.has(f.key) ? <>: <b>{f.toLabel}</b></> : <>, not like the rest</>}</>
                  : <><b>{f.label}</b> ({plural(f.photos, 'photo')}) looks like <b>{f.toLabel}</b></>}
                <span className="block text-xs text-muted">{kind === 'same' ? `Moves into ${f.toLabel}’s folder` : f.toLabel && !own.has(f.key) ? `Moves into ${f.toLabel}’s folder` : 'Moves into a new person’s folder'}
                  {kind === 'split' && f.toLabel && <> · <button className="text-accent hover:underline" onClick={e => { e.preventDefault(); setOwn(s => flip(s, f.key)); }}>{own.has(f.key) ? `Use ${f.toLabel}` : 'Use a new folder'}</button></>}</span>
              </span>
            </label>
            <Button variant="ghost" className="!h-8 text-xs shrink-0" disabled={!!busy} onClick={() => dismiss(f)} title="Leave it as it is and do not suggest it again">Not a mix-up</Button>
          </div>
        ))}
        {all.length > shown && <Button variant="ghost" className="!h-8" onClick={() => setShown(n => n + PAGE)}>Show more</Button>}
      </section>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center" onClick={() => !busy && onClose()}>
      <div className="w-[860px] max-w-[94vw] max-h-[88vh] flex flex-col rounded-2xl bg-panel border border-line shadow-2xl p-5 gap-3" onClick={e => e.stopPropagation()} role="dialog" aria-label="Check for mix-ups" data-testid="mix-check">
        <div className="flex items-center gap-3">
          <div className="font-semibold mr-auto truncate">Check for mix-ups{person ? `: ${person.label}` : ''}</div>
          {check?.canUndo && <Button variant="ghost" className="!h-8" disabled={!!busy} onClick={() => void move(true)}>{busy === 'undo' ? `Putting back…${pct}` : 'Undo last move'}</Button>}
        </div>
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="flex-1 min-h-0 overflow-auto space-y-5 pr-1">
          {!check && !error && <div className="text-sm text-muted py-6" role="status">{person ? `Comparing ${person.label}’s photos with everyone else’s…` : 'Comparing the faces in this folder…'}{pct}</div>}
          {check && !list.length && <div className="text-sm text-muted py-6">{person ? `No mix-ups found for ${person.label}.` : 'No mix-ups found.'}</div>}
          {section('split', 'Someone else in a folder', 'Left: the photos in question. Right: the rest of the folder.')}
          {section('same', 'Probably the same person', 'Often photos from the side, or with another look.')}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted mr-auto">Tick what is right. Photos move between person folders; nothing is deleted.</span>
          <Button variant="ghost" onClick={onClose} disabled={!!busy}>Close</Button>
          <Button variant="primary" disabled={!!busy || !count} onClick={() => void move(false)}>{busy === 'move' ? `Moving…${pct}` : count ? `Move ${plural(count, 'photo')}` : 'Move photos'}</Button>
        </div>
      </div>
    </div>
  );
}

const Faces = ({ urls, dim }: { urls?: string[]; dim?: boolean }) => (
  <span className={`grid grid-cols-3 gap-0.5 shrink-0 w-[124px] ${dim ? 'opacity-80' : ''}`}>
    {(urls ?? []).slice(0, 6).map(u => <img key={u} src={u} alt="" loading="lazy" decoding="async" className="w-10 h-10 rounded object-cover" />)}
  </span>
);
