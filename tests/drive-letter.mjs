// A folder as a drive of its own (Windows' `subst`), for what only happens with whole drives. Call off() when done.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
export function asDrive(dir) {
  const letter = [...'QRSTUVW'].find(l => !fs.existsSync(`${l}:\\`));
  if (!letter) throw new Error('No free drive letter');
  execFileSync('subst', [`${letter}:`, dir]);
  return { root: `${letter}:\\`, off: () => { try { execFileSync('subst', [`${letter}:`, '/D'], { stdio: 'ignore' }); } catch { /* off already */ } } };
}
