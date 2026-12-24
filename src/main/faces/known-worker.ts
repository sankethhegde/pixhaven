// 1.2.5: worker thread for known.ts: counts, answers, ends. Reads only.
import { parentPort, workerData } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import { countKnown } from './known';

const { dbPath, minPhotos } = workerData as { dbPath: string; minPhotos: number };
const db = new DatabaseSync(dbPath, { readOnly: true });
db.exec('PRAGMA busy_timeout = 5000;');
const rows = countKnown(db, minPhotos);
db.close();
parentPort!.postMessage(rows);
