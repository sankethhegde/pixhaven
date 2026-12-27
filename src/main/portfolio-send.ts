// 1.2.7 (PIX-23) Photos → "Add to People Portfolio": the person folders that have a name are sent to People Portfolio.
// Its people live inside the browser, so nothing can be added there from outside: PixHaven leaves a list
// (pixhaven-people.json) in the folder People Portfolio backs up to; People Portfolio shows it and the user adds it with
// one click there. Someone who is already there (by name) only gets the folder linked. No Electron imports.
import fs from 'node:fs';
import path from 'node:path';
import type { PortfolioSendPerson } from '@shared/types';
import { load, newestBackup } from './portfolio-service';

export const SEND_FILE = 'pixhaven-people.json';
export interface SendPerson { name: string; folder: string; photos: number; cover: string | null }   // paths inside the root, with /
export interface SendBatch { rootName: string; root: string; createdAt: string; people: SendPerson[] }
interface SendFile { app: 'pixhaven-people'; version: 1; batches: SendBatch[] }

const norm = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const same = (a: string, b: string) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/** What People Portfolio already knows about these folders, from its newest backup. */
export function states(backupDir: string, folders: { id: number; name: string; dir: string; photos: number }[]): PortfolioSendPerson[] {
  const people = newestBackup(backupDir) ? load(backupDir).people : [];
  const byName = new Map<string, typeof people>();
  for (const p of people) if (p.name) byName.set(norm(p.name), [...(byName.get(norm(p.name)) ?? []), p]);
  return folders.map(f => {
    const hits = byName.get(norm(f.name)) ?? [];
    const link = hits[0]?.folder;
    const state = hits.length === 0 ? 'new' : hits.length > 1 ? 'twice' : !link ? 'link'
      : link.source === 'local' && link.name.toLowerCase() === path.basename(f.dir).toLowerCase() ? 'linked' : 'other';
    return { ...f, state };
  });
}

function read(dir: string): SendFile {
  try {
    const f = JSON.parse(fs.readFileSync(path.join(dir, SEND_FILE), 'utf8')) as SendFile;
    if (f.app === 'pixhaven-people' && Array.isArray(f.batches)) return f;
  } catch { /* none waiting */ }
  return { app: 'pixhaven-people', version: 1, batches: [] };
}
/** People sent and not added in People Portfolio yet (it deletes the file when they are). */
export const waiting = (dir: string) => read(dir).batches.reduce((n, b) => n + b.people.length, 0);

/** Adds these people to the list waiting for People Portfolio (someone already waiting is replaced). */
export function send(dir: string, root: string, people: { name: string; dir: string; photos: number; cover: string | null }[], now = new Date()): number {
  const rel = (p: string) => path.relative(root, p).split(path.sep).join('/');
  const file = read(dir);
  const batch = file.batches.find(b => same(b.root, root)) ?? { rootName: path.basename(root) || root, root, createdAt: '', people: [] };
  const next = people.map(p => ({ name: p.name, folder: rel(p.dir), photos: p.photos, cover: p.cover ? rel(p.cover) : null }));
  const sent = new Set(next.map(p => p.folder.toLowerCase()));
  batch.people = [...batch.people.filter(p => !sent.has(p.folder.toLowerCase())), ...next];
  batch.createdAt = now.toISOString();
  file.batches = [...file.batches.filter(b => b !== batch), batch];
  const to = path.join(dir, SEND_FILE);
  fs.writeFileSync(`${to}.tmp`, JSON.stringify(file, null, 1));
  fs.renameSync(`${to}.tmp`, to);
  return next.length;
}
