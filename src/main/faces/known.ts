// 1.2.5 (PIX-14, PIX-15): what the face database knows about each folder, counted in one go. Runs in a worker
// (known-worker.ts): right after Windows starts none of the database is in memory, and reading it from the disk held
// the window for seconds. No Electron imports.
import type { Db } from '../db';

export interface KnownRow {
  id: number; path: string; last_scan: number | null; people: number; photos: number; sorted: number | null; dirs: number;
  faces: number; maxFace: number;      // faces with a person, and the newest of them: changes when people change
}

export function countKnown(db: Db, minPhotos: number): KnownRow[] {
  const rows = db.prepare(`SELECT f.id, f.path, f.last_scan,
      (SELECT COUNT(*) FROM people p WHERE p.folder_id = f.id AND (p.dir IS NOT NULL OR (SELECT COUNT(DISTINCT x.image_id) FROM faces x
        WHERE x.person_id = p.id AND x.removed = 0) >= ?)) AS people,
      (SELECT COUNT(*) FROM images i WHERE i.folder_id = f.id AND i.status = 'done') AS photos,
      (SELECT MAX(created) FROM sorts s WHERE s.folder_id = f.id AND s.state = 'done') AS sorted,
      (SELECT COUNT(*) FROM people p WHERE p.folder_id = f.id AND p.dir IS NOT NULL) AS dirs
    FROM folders f ORDER BY COALESCE(sorted, f.last_scan, 0) DESC`).all(minPhotos) as unknown as Omit<KnownRow, 'faces' | 'maxFace'>[];
  const faces = db.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(f.id), 0) AS m FROM people p JOIN faces f ON f.person_id = p.id WHERE p.folder_id = ?');
  return rows.map(r => {
    const x = (r.people ? faces.get(r.id) : { n: 0, m: 0 }) as { n: number; m: number };
    return { ...r, faces: x.n, maxFace: x.m };
  });
}
