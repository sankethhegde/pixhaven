// 1.2.5 (PIX-21): two copies of a video side by side, playing together, to be sure before choosing. Both are lined up:
// a sped-up copy keeps pace, a clip starts at its place in the longer video. Only looks: nothing is saved or moved.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DupeVideo, PlayInfo, PlayStream } from '@shared/types';
import { api, errorText, fmtBytes, fmtClock } from '../api';
import { playerCaps } from './Player';
import { Button, Icon } from './ui';

interface Side { info: PlayInfo; stream: PlayStream }
export interface CompareWhat { videos: DupeVideo[]; left: string; right: string; offset?: number }   // offset: left's time − right's time, when not simply the same video

const folderOf = (p: string) => p.replace(/[\\/][^\\/]*$/, '');

export function CompareVideos({ what, onClose, onKeep }: { what: CompareWhat; onClose: () => void; onKeep?: (path: string) => void }) {
  const [paths, setPaths] = useState<[string, string]>([what.left, what.right]);
  const [sides, setSides] = useState<[Side | null, Side | null]>([null, null]);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(true);
  const [now, setNow] = useState(0);              // the left video's time
  const [sound, setSound] = useState<0 | 1>(0);
  const els = useRef<[HTMLVideoElement | null, HTMLVideoElement | null]>([null, null]);
  const at = useRef<[number, number]>([0, 0]);    // where each should be once its (new) stream has loaded
  const v = (i: 0 | 1) => what.videos.find(x => x.path === paths[i])!;
  const speed = what.offset === undefined && v(0).duration && v(1).duration ? v(1).duration / v(0).duration : 1;
  const toRight = useCallback((t: number) => (what.offset === undefined ? t * speed : t - what.offset), [what.offset, speed]);

  const place = useCallback(async (i: 0 | 1, s: Side, t: number) => {
    const to = Math.max(0, Math.min(t, Math.max(0, s.info.duration - 0.3)));
    at.current[i] = to;
    if (s.stream.mode === 'direct') { const e = els.current[i]; if (e) e.currentTime = to; return; }
    const stream = await api.player.seek(s.info.session, to);
    setSides(x => { const n = [...x] as [Side | null, Side | null]; if (n[i]?.info.session === s.info.session) n[i] = { info: s.info, stream }; return n; });
  }, []);

  useEffect(() => {
    let live = true;
    const open: string[] = [];
    setSides([null, null]); setError(null); setPaused(true);
    const start = Math.max(0, what.offset ?? 0);
    void Promise.all(paths.map(p => api.player.open(p, playerCaps()).then(i => { open.push(i.session); if (!live) void api.player.close(i.session); return i; }))).then(async infos => {
      if (!live) return;
      const s = infos.map(info => ({ info, stream: info as PlayStream })) as [Side, Side];
      at.current = [start, 0]; setNow(start); setSides(s);
      if (start) await place(0, s[0], start);
      if (what.offset !== undefined && what.offset < 0) await place(1, s[1], -what.offset);
    }).catch(e => live && setError(errorText(e)));
    return () => { live = false; for (const id of open) void api.player.close(id); };
  }, [paths, what.offset, place]);

  const both = (f: (e: HTMLVideoElement) => void) => els.current.forEach(e => e && f(e));
  const toggle = useCallback(() => { setPaused(p => { both(e => { if (p) void e.play().catch(() => {}); else e.pause(); }); return !p; }); }, []);
  const seek = (t: number) => { setNow(t); if (sides[0]) void place(0, sides[0], t).catch(e => setError(errorText(e))); if (sides[1]) void place(1, sides[1], toRight(t)).catch(e => setError(errorText(e))); };
  useEffect(() => { els.current.forEach((e, i) => { if (e) { e.muted = i !== sound; e.playbackRate = i ? Math.min(4, Math.max(0.25, speed)) : 1; } }); }, [sides, sound, speed]);
  // Kept together: a right video that drifts is put back (only for files played directly; streams start together).
  useEffect(() => {
    const t = setInterval(() => {
      const [a, b] = els.current, [sa, sb] = sides;
      if (!a || !b || !sa || !sb || a.seeking || b.seeking || a.paused) return;
      const l = sa.stream.base + a.currentTime;
      setNow(l);
      const want = toRight(l), has = sb.stream.base + b.currentTime;
      if (sb.stream.mode === 'direct' && want >= 0 && want < sb.info.duration - 0.5 && Math.abs(want - has) > 0.35) b.currentTime = want;
    }, 500);
    return () => clearInterval(t);
  }, [sides, toRight]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); toggle(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [onClose, toggle]);

  const total = v(0).duration;
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-6" onClick={onClose}>
      <div className="w-full max-w-[1200px] max-h-full overflow-auto rounded-2xl bg-panel border border-line shadow-2xl p-5 space-y-4" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Compare two videos" data-testid="compare-videos">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold mr-auto">Compare side by side</h2>
          <button onClick={onClose} className="text-muted hover:text-fg" aria-label="Close"><Icon name="x" size={18} /></button>
        </div>
        {error && <div className="text-sm text-danger" role="alert">Could not play them: {error}</div>}
        <div className="grid grid-cols-2 gap-4">
          {([0, 1] as const).map(i => {
            const s = sides[i], x = v(i);
            return (
              <div key={i} className="min-w-0 space-y-2" data-compare-side={x.name}>
                <div className="aspect-video bg-black rounded-lg overflow-hidden flex items-center justify-center">
                  {s ? <video ref={e => { els.current[i] = e; }} key={s.stream.url} src={s.stream.url} muted={i !== sound} preload="auto" className="w-full h-full object-contain"
                    onLoadedMetadata={e => { const el = e.currentTarget; if (s.stream.mode === 'direct' && at.current[i]) el.currentTime = at.current[i]; el.playbackRate = i ? Math.min(4, Math.max(0.25, speed)) : 1; if (!paused) void el.play().catch(() => {}); }}
                    onError={() => setError(`${x.name} could not be shown.`)} /> : !error && <span className="text-sm text-white/60">Opening…</span>}
                </div>
                {what.videos.length > 2 ? (
                  <select className="w-full h-9 rounded-lg border border-line bg-bg px-2 text-sm" value={paths[i]} aria-label={i ? 'Right video' : 'Left video'}
                    onChange={e => { const p = e.target.value; setPaths(old => (i ? [old[0] === p ? old[1] : old[0], p] : [p, old[1] === p ? old[0] : old[1]])); }}>
                    {what.videos.map(o => <option key={o.path} value={o.path}>{o.name}</option>)}
                  </select>
                ) : <div className="text-sm font-medium truncate" title={x.path}>{x.name}</div>}
                <div className="text-xs text-muted truncate" title={folderOf(x.path)}>{folderOf(x.path)}</div>
                <div className="flex items-center gap-2 text-xs text-muted">
                  <span>{[x.width && x.height ? `${x.width} × ${x.height}` : '', fmtBytes(x.size), fmtClock(x.duration)].filter(Boolean).join(' · ')}</span>
                  <Button className="!h-7 ml-auto" variant="ghost" aria-pressed={sound === i} onClick={() => setSound(i)}>{sound === i ? 'Sound on' : 'Hear this one'}</Button>
                  {onKeep && <Button className="!h-7" onClick={() => { onKeep(x.path); onClose(); }}>Keep this one</Button>}
                </div>
              </div>
            );
          })}
        </div>
        <div className="flex items-center gap-3">
          <Button variant="primary" disabled={!sides[0] || !sides[1]} onClick={toggle} data-testid="compare-play">{paused ? 'Play both' : 'Pause'}</Button>
          <span className="text-xs tabular-nums text-muted">{fmtClock(now)}</span>
          <input type="range" className="flex-1 accent-[var(--color-accent)]" min={0} max={Math.max(1, Math.floor(total))} step={1} value={Math.min(now, total)} onChange={e => seek(Number(e.target.value))} aria-label="Position in both videos" data-testid="compare-seek" />
          <span className="text-xs tabular-nums text-muted">{fmtClock(total)}</span>
        </div>
      </div>
    </div>
  );
}
