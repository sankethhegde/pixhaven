// 1.2.0 Home dashboard: time spent in PixHaven and how often each feature was used, kept in <userData>/stats.json.
// Time counts only while the window is in front and the computer is in use (no input for 2 minutes = away).
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { StatKey } from '@shared/types';
import { log } from './logger';

interface StatsFile { since: number; days: Record<string, number>; counts: Partial<Record<StatKey, number>> }

const TICK = 15;          // seconds between checks
const AWAY_AFTER = 120;   // seconds without keyboard or mouse input
let data: StatsFile | null = null;
let dirty = false;
let timer: NodeJS.Timeout | null = null;

const file = () => path.join(app.getPath('userData'), 'stats.json');
export const dayKey = (t = new Date()) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;

function load(): StatsFile {
  if (data) return data;
  try { data = JSON.parse(fs.readFileSync(file(), 'utf8')) as StatsFile; }
  catch { data = { since: Date.now(), days: {}, counts: {} }; dirty = true; }
  data.days ??= {}; data.counts ??= {};
  return data;
}

export function flush(): void {
  if (!dirty || !data) return;
  try { fs.writeFileSync(file(), JSON.stringify(data)); dirty = false; }
  catch (e) { log('warn', 'Saving usage stats failed', e); }
}

/** One more (or n more) of something done with PixHaven. */
export function add(key: StatKey, n = 1): void {
  if (!(n > 0)) return;
  const d = load();
  d.counts[key] = (d.counts[key] ?? 0) + n;
  dirty = true;
  flush();
}

/** Starts counting time; `active()` says whether the window is in front and the computer in use. */
export function startClock(active: () => boolean): void {
  load();
  let ticks = 0;
  timer = setInterval(() => {
    if (active()) {
      const d = load(), k = dayKey();
      d.days[k] = (d.days[k] ?? 0) + TICK;
      dirty = true;
    }
    if (++ticks % 4 === 0) flush();   // once a minute
  }, TICK * 1000);
  timer.unref?.();
  app.on('before-quit', () => { if (timer) clearInterval(timer); flush(); });
}

export const awayAfter = AWAY_AFTER;

export function summary(): { time: { today: number; week: number; all: number; days: { day: string; seconds: number }[]; days14: { day: string; seconds: number }[] }; counts: Record<StatKey, number>; since: number } {
  const d = load();
  const days: { day: string; seconds: number }[] = [];
  for (let i = 6; i >= 0; i--) { const t = new Date(); t.setDate(t.getDate() - i); const k = dayKey(t); days.push({ day: k, seconds: d.days[k] ?? 0 }); }
  const days14: { day: string; seconds: number }[] = [];
  for (let i = 13; i >= 0; i--) { const t = new Date(); t.setDate(t.getDate() - i); const k = dayKey(t); days14.push({ day: k, seconds: d.days[k] ?? 0 }); }
  const keys: StatKey[] = ['upscaled', 'generated', 'converted', 'sorted', 'tidied', 'dupesRemoved', 'wallpapers'];
  return {
    time: { today: days[6].seconds, week: days.reduce((a, x) => a + x.seconds, 0), all: Object.values(d.days).reduce((a, x) => a + x, 0), days, days14 },
    counts: Object.fromEntries(keys.map(k => [k, d.counts[k] ?? 0])) as Record<StatKey, number>,
    since: d.since,
  };
}
