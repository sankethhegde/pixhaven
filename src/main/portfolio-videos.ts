// 1.2.8 (PIX-25): how many videos each person of People Portfolio is in, for its side panel. A video counts when it has a
// label with the person's name (the same match as the card beside a playing video). PixHaven leaves the counts in the
// folder People Portfolio backs up to (pixhaven-videos.json); People Portfolio only reads them. Only names People
// Portfolio already has are written, and hidden videos are never counted. No Electron imports.
import fs from 'node:fs';
import path from 'node:path';
import { mediaKind } from '@shared/types';
import { load, newestBackup } from './portfolio-service';

export const VIDEOS_FILE = 'pixhaven-videos.json';
export interface LabelledFile { label: string; path: string; fingerprint: string }
interface VideosFile { app: 'pixhaven-videos'; version: 1; updatedAt: string; people: { name: string; videos: number }[] }

const norm = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

/** Videos per person; copies of one video count once. People without any are left out. */
export function countVideos(names: string[], files: LabelledFile[], hidden: ((p: string) => boolean) | null): { name: string; videos: number }[] {
  const sets = new Map<string, Set<string>>(), nameOf = new Map<string, string>();
  for (const n of names) if (n?.trim() && !nameOf.has(norm(n))) nameOf.set(norm(n), n.trim());
  for (const f of files) {
    const k = norm(f.label);
    if (!nameOf.has(k) || mediaKind(f.path) !== 'video' || hidden?.(f.path)) continue;
    sets.set(k, (sets.get(k) ?? new Set()).add(f.fingerprint || f.path));
  }
  return [...sets].map(([k, s]) => ({ name: nameOf.get(k)!, videos: s.size })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Writes the counts when they changed. Returns the number of people, or null when there was nothing to do. */
export function writeCounts(dir: string | null, files: () => LabelledFile[], hidden: () => ((p: string) => boolean) | null, now = new Date()): number | null {
  if (!dir || !newestBackup(dir)) return null;      // not set up, or its drive is not connected
  const people = countVideos(load(dir).people.map(p => p.name), files(), hidden());
  const to = path.join(dir, VIDEOS_FILE);
  try {
    const old = JSON.parse(fs.readFileSync(to, 'utf8')) as VideosFile;
    if (JSON.stringify(old.people) === JSON.stringify(people)) return null;
  } catch { /* none yet */ }
  const file: VideosFile = { app: 'pixhaven-videos', version: 1, updatedAt: now.toISOString(), people };
  fs.writeFileSync(`${to}.tmp`, JSON.stringify(file, null, 1));
  fs.renameSync(`${to}.tmp`, to);
  return people.length;
}
