// 1.2.5 (PIX-19): the Image Generator and "Describe a picture" are gone. What they kept in the app's own data goes too:
// the two downloaded models (about 2.8 GB) and the generator's history list. Pictures made with it are never touched.
import fs from 'node:fs';
import path from 'node:path';
import { log } from './logger';

export async function removeRetired(userData: string): Promise<string[]> {
  const gone: string[] = [];
  for (const rel of ['models/generator', 'models/describe', 'generator-history.json']) {
    const p = path.join(userData, ...rel.split('/'));
    try {
      await fs.promises.access(p);
      await fs.promises.rm(p, { recursive: true, force: true });
      gone.push(rel);
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') log('warn', `Could not remove ${rel} of the old Image Generator`, e); }
  }
  if (gone.length) log('info', `Image Generator removed: ${gone.join(', ')} deleted from the app data`);
  return gone;
}
