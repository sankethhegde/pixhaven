// 1.2.5 (PIX-21): worker thread that compares the fingerprints of all videos, so the window stays free meanwhile.
import { parentPort, workerData } from 'node:worker_threads';
import { findPairs, planDupes, type Fingerprint, type VideoFacts } from './video-match';

const { fps, facts, exact, notDupes } = workerData as { fps: Fingerprint[]; facts: VideoFacts[]; exact: [number, number][]; notDupes: string[] };
const no = new Set(notDupes);
const free = (a: number, b: number) => !no.has(a < b ? `${a}|${b}` : `${b}|${a}`);
parentPort!.postMessage(planDupes(facts, findPairs(fps).filter(p => free(p.a, p.b)), exact.filter(([a, b]) => free(a, b))));
