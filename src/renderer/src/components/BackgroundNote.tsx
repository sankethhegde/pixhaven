// 1.1.2: what PixHaven is doing in the background on its own (keeping watched folders up to date), with Pause. Shown in
// the sidebar only while it works or waits, so the fans are never a mystery. Jobs you start have the job queue.
import { useEffect, useState } from 'react';
import type { WatchedFolder } from '@shared/types';
import { api } from '../api';
import { Icon } from './ui';

const nameOf = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;

export function BackgroundNote() {
  const [folders, setFolders] = useState<WatchedFolder[]>([]);
  const [why, setWhy] = useState<string[]>([]);
  useEffect(() => {
    const read = () => void api.watch.pausedBy().then(setWhy).catch(() => {});
    void api.watch.list().then(setFolders);
    read();
    const off = api.onWatchStatus(s => { setFolders(s); read(); });
    return off;
  }, []);
  const busy = folders.find(f => f.state === 'indexing' || f.state === 'paused');
  if (!busy) return null;
  const byUser = why.includes('user'), byBattery = why.includes('battery');
  const paused = busy.state === 'paused';
  const detail = paused
    ? (byBattery && !byUser ? `On battery: ${nameOf(busy.path)} is checked when plugged in` : `Checking ${nameOf(busy.path)} is paused`)
    : `Checking ${nameOf(busy.path)} for photos and videos${busy.scanned ? ` · ${busy.scanned.toLocaleString()} found` : ''}`;
  // 1.2.0: a compact rail item; the details are in the tooltip (and read out by screen readers).
  return (
    <div className="w-[78px] rounded-xl px-1 py-1.5 flex flex-col items-center gap-1 text-[10.5px] leading-[1.15] font-semibold text-center text-muted" role="status"
      title={`${detail}. ${busy.path}`} data-testid="background-note" data-state={paused ? 'paused' : 'working'}>
      {paused ? <Icon name="pause" size={16} /> : <span className="h-4 w-4 rounded-full border-2 border-accent border-t-transparent animate-spin shrink-0" />}
      <span>{paused ? 'Paused' : 'Working'}</span>
      <span className="sr-only">{detail}</span>
      {(!paused || byUser) && (
        <button className="text-accent hover:underline" onClick={() => void api.watch.pauseUser(!byUser).then(() => api.watch.pausedBy().then(setWhy))} data-testid="background-pause">
          {byUser ? 'Resume' : 'Pause'}
        </button>
      )}
    </div>
  );
}
