// 1.2.7 (PIX-23) Photos → "Add to People Portfolio": which named people go there. New names become new people, names
// already there get this folder linked. They are added in People Portfolio, with one click (its data is in the browser).
import { useEffect, useState } from 'react';
import type { PortfolioSendPlan } from '@shared/types';
import { api, errorText } from '../api';
import { Button, Notice } from './ui';

const plural = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'person' : 'people'}`;
const TEXT = { new: 'New person', link: 'Already there: folder will be linked', linked: 'Linked already', other: 'Linked to another folder: left as it is', twice: 'Two people have this name there: left as it is' } as const;

export function PortfolioSend({ root, only, onDone, onClose }: { root: string; only: number | null; onDone: (note: string) => void; onClose: () => void }) {
  const [plan, setPlan] = useState<PortfolioSendPlan | null>(null);
  const [off, setOff] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.portfolio.sendPlan(root).then(setPlan).catch(e => setError(errorText(e))); }, [root]);
  const people = (plan?.people ?? []).filter(p => only === null || p.id === only);
  const able = people.filter(p => p.state === 'new' || p.state === 'link');
  const pick = able.filter(p => !off.has(p.id));
  const send = async () => {
    setBusy(true);
    try { const n = await api.portfolio.send(root, pick.map(p => p.id)); onDone(`Sent ${plural(n)} to People Portfolio. Open it in your browser and click “Add…” in the message at the top (or its menu → People from PixHaven).`); }
    catch (e) { setError(errorText(e)); setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center" onClick={() => !busy && onClose()}>
      <div className="w-[560px] max-h-[84vh] flex flex-col rounded-2xl bg-panel border border-line shadow-2xl p-5 gap-3" onClick={e => e.stopPropagation()} role="dialog" aria-label="Add to People Portfolio" data-testid="portfolio-send">
        <div className="font-semibold">Add to People Portfolio</div>
        {error && <Notice tone="danger">{error}</Notice>}
        {!plan && !error && <div className="text-sm text-muted py-4">Reading People Portfolio’s last backup…</div>}
        {plan && !plan.ready && <Notice tone="warn">{plan.reason}</Notice>}
        {plan?.ready && <>
          <div className="text-sm text-muted" data-testid="portfolio-send-summary">
            {people.filter(p => p.state === 'new').length} new · {people.filter(p => p.state === 'link').length} to link{people.length - able.length ? ` · ${people.length - able.length} left as they are` : ''}
            {only === null && plan.unnamed > 0 && <> · {plural(plan.unnamed)} without a name (Person 1, Person 2…) are not sent</>}
          </div>
          {people.length > 0 && <div className="flex-1 min-h-0 overflow-auto rounded-xl border border-line divide-y divide-line">
            {people.map(p => {
              const ok = p.state === 'new' || p.state === 'link';
              return (
                <label key={p.id} className="flex items-center gap-3 px-3 h-11 text-sm" data-send-person={p.name} data-state={p.state}>
                  <input type="checkbox" disabled={!ok || busy} checked={ok && !off.has(p.id)} onChange={() => setOff(s => { const n = new Set(s); if (!n.delete(p.id)) n.add(p.id); return n; })} />
                  <span className="truncate flex-1">{p.name} <span className="text-muted">· {p.photos.toLocaleString()} photos</span></span>
                  <span className={`text-xs ${p.state === 'new' ? 'text-accent' : 'text-muted'}`}>{TEXT[p.state]}</span>
                </label>
              );
            })}
          </div>}
          {!people.length && <div className="text-sm text-muted">Nobody here has a name yet. Rename a person’s folder first.</div>}
          {plan.waiting > 0 && <div className="text-xs text-muted">{plural(plan.waiting)} sent before {plan.waiting === 1 ? 'is' : 'are'} still waiting to be added in People Portfolio.</div>}
        </>}
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" disabled={busy || !pick.length} onClick={() => void send()}>{pick.length ? `Send ${plural(pick.length)}` : 'Send'}</Button>
        </div>
      </div>
    </div>
  );
}
