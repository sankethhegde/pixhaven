// 1.2.3 (PIX-8): why a video will not play, in words, with what can be done about it. The player asks when opening
// fails, when the <video> gives up even after converting, or when a video stops well before its end (it used to jump
// to the next video then, which looked like "it skips"). Nothing here changes the original file: Repair writes a new
// copy next to it ("<name> (repaired).mp4") and the player plays that.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { PlayFix, PlayProblem, PlayProblemKind } from '@shared/types';
import { isAttic } from './attic/client';
import { tool, lowPriority } from './library/ffmpeg';
import { encoderArgs, pickEncoder, probeMedia } from './library/player';
import { log } from './logger';

const fmt = (s: number) => { const t = Math.max(0, Math.round(s)); const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, x = t % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(x).padStart(2, '0')}`; };

/** The useful lines of an FFmpeg/ffprobe/Node error (no banner, no repeats), at most 6. */
export function technicalLines(text: string): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.replace(/^\[[^\]]+ @ 0x[0-9a-f]+\]\s*/i, '').trim();
    if (!l || seen.has(l) || /^(ffmpeg|ffprobe) version|^built with|^configuration:|^lib\w+\s+\d/i.test(l)) continue;
    seen.add(l); out.push(l);
  }
  return out.slice(-6).join('\n');
}

const problem = (kind: PlayProblemKind, title: string, detail: string, technical: string, fixes: PlayFix[]): PlayProblem => ({ kind, title, detail, technical, fixes });

/** What an error message means, for a file that is there (pure; tested in play-doctor.test). */
export function classify(text: string): PlayProblem {
  const t = technicalLines(text);
  if (/moov atom not found/i.test(text))
    return problem('incomplete', 'This video file is incomplete',
      'Its index (the "moov" part that says where every frame is) is missing. That happens when a download, copy or recording stopped before the end. A repaired copy can sometimes be made from what is there.', t, ['repair', 'show', 'retry']);
  if (/EACCES|EPERM|Permission denied|being used by another process|EBUSY/i.test(text))
    return problem('access', 'Windows would not let PixHaven open it',
      'Another program may have the file open, or this folder needs permission PixHaven does not have. Close other programs using it and try again.', t, ['retry', 'show']);
  if (/Invalid data found when processing input|could not find codec parameters|Invalid NAL unit|error while decoding|corrupt|non-existing PPS|missing picture|Header missing|partial file|End of file/i.test(text))
    return problem('damaged', 'Part of this video is damaged',
      'FFmpeg found data it cannot read. The file may be cut short or partly broken; a repaired copy keeps what can be read.', t, ['repair', 'show', 'retry']);
  if (/Unknown decoder|Decoder .* not found|unsupported codec|not supported/i.test(text))
    return problem('unsupported', 'This video uses a format PixHaven cannot play',
      'Neither the player nor PixHaven’s FFmpeg can decode it. A converted copy may still be possible.', t, ['repair', 'show']);
  if (/took too long|timed? ?out/i.test(text))
    return problem('slow', 'The video took too long to open',
      'The drive may be asleep or slow (a network or USB drive). Try again in a moment.', t, ['retry', 'show']);
  return problem('unknown', 'This video could not be played', 'The details below are what FFmpeg or the player said.', t, ['retry', 'repair', 'show']);
}

/** Looks at the file itself: is it there, is the drive connected, is it empty, can FFmpeg read it. */
export async function diagnose(file: string, ctx: { error?: string; streamError?: string; reached?: number; duration?: number } = {}): Promise<PlayProblem> {
  const said = [ctx.error, ctx.streamError].filter(Boolean).join('\n');
  if (isAttic(file)) {
    const p = classify(said);
    return { ...p, detail: `${p.detail} It is on Attic: check that Attic Hub is running and reachable.`, fixes: ['retry'] };
  }
  const st = await fs.promises.stat(file).catch((e: NodeJS.ErrnoException) => e);
  if (st instanceof Error) {
    if ((st as NodeJS.ErrnoException).code === 'ENOENT' || (st as NodeJS.ErrnoException).code === 'ENOTDIR') {
      const root = path.parse(file).root;
      if (root && !fs.existsSync(root))
        return problem('missing-drive', `Drive ${root.replace(/\\$/, '')} is not connected`,
          `This video is on ${root.replace(/\\$/, '')}, which is not plugged in or not awake. Connect it and try again.`, file, ['retry']);
      const dir = path.dirname(file);
      if (!fs.existsSync(dir))
        return problem('missing', 'Its folder is gone', `The folder "${path.basename(dir)}" was moved, renamed or deleted, so the video is not where the library last saw it.`, file, ['retry']);
      return problem('missing', 'The video is not there any more', 'It was moved, renamed or deleted since the library last looked. Its folder is still there.', file, ['show', 'retry']);
    }
    return classify(`${st.message}\n${said}`);
  }
  if (st.size === 0) return problem('empty', 'The file is empty (0 bytes)', 'Nothing was saved into it: the download or copy did not finish. There is nothing to repair.', file, ['show']);

  // Ended well before its length: the rest of the file is missing or unreadable.
  if (ctx.reached !== undefined && ctx.duration && ctx.duration - ctx.reached > 5) {
    const p = said ? classify(said) : null;
    return problem('ended-early', `The video stops at ${fmt(ctx.reached)} of ${fmt(ctx.duration)}`,
      'The rest of the file is missing or cannot be read (often a download or copy that did not finish). A repaired copy can fix the length so it plays to where the data ends.',
      p?.technical || '', ['repair', 'retry', 'show']);
  }
  try {
    const probe = await probeMedia(file).catch(async e => { throw new Error(`${await probeText(file)}\n${(e as Error).message}`); });
    if (!probe.video) return problem('no-video', 'There is no picture in this file', 'It has sound only (or its picture track is missing), so there is nothing to show.', `${probe.format}; ${probe.audio.length} sound track(s)`, ['show']);
    if (said) return classify(said);
    return problem('unknown', 'This video could not be played', 'The file looks fine to FFmpeg, so this may be a passing problem. Try again; if it keeps failing, a repaired copy usually plays.',
      `${probe.video.codec.toUpperCase()} ${probe.video.width}×${probe.video.height} · ${probe.format}`, ['retry', 'repair', 'show']);
  } catch (e) {
    return classify(`${(e as Error).message}\n${said}`);
  }
}

/** Everything ffprobe says about a file it cannot read (the usual error keeps only its last line, which hides the
 *  telling one, e.g. "moov atom not found" before "Invalid data found"). */
function probeText(file: string): Promise<string> {
  return new Promise(resolve => {
    const p = spawn(tool('ffprobe'), ['-v', 'error', '-i', file], { windowsHide: true });
    let err = '';
    const timer = setTimeout(() => p.kill(), 15000);
    p.stderr.on('data', d => { if (err.length < 6000) err += d; });
    p.on('error', () => { clearTimeout(timer); resolve(''); });
    p.on('close', () => { clearTimeout(timer); resolve(err); });
  });
}

/** Where the repaired copy goes: next to the original, never over anything. */
export function repairedName(file: string): string {
  const dir = path.dirname(file);
  const base = path.basename(file, path.extname(file)).replace(/ \(repaired(?: \d+)?\)$/, '');
  for (let n = 1; ; n++) {
    const p = path.join(dir, `${base} (repaired${n > 1 ? ` ${n}` : ''}).mp4`);
    if (!fs.existsSync(p)) return p;
  }
}

function ffmpeg(args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(tool('ffmpeg'), args, { windowsHide: true });
    lowPriority(p);
    let err = '';
    const timer = setTimeout(() => { p.kill(); reject(new Error('The repair took too long and was stopped.')); }, timeoutMs);
    p.stderr.on('data', d => { if (err.length < 8000) err += d; });
    p.on('error', e => { clearTimeout(timer); reject(e); });
    p.on('close', code => { clearTimeout(timer); if (code === 0) resolve(err); else reject(new Error(technicalLines(err) || `FFmpeg exited with ${code}`)); });
  });
}

const playable = async (f: string) => { try { const p = await probeMedia(f); return !!p.video && p.duration > 0.5; } catch { return false; } };

/**
 * Makes a playable copy: first by re-packaging (fast, no quality change), reading past broken parts and rebuilding
 * the timing; when that gives nothing playable, by converting (this PC's video encoder, as the player uses).
 */
export async function repair(file: string): Promise<{ path: string; how: 'copied' | 'converted' }> {
  if (isAttic(file)) throw new Error('Videos on Attic cannot be repaired from here. Copy it to this PC first.');
  const out = repairedName(file);
  const tolerant = ['-v', 'error', '-nostdin', '-err_detect', 'ignore_err', '-fflags', '+genpts+discardcorrupt+igndts', '-i', file];
  try {
    await ffmpeg([...tolerant, '-map', '0:V:0', '-map', '0:a?', '-c', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-avoid_negative_ts', 'make_zero', '-y', out], 15 * 60_000);
    if (await playable(out)) { log('info', `Repaired ${path.basename(file)} by copying → ${path.basename(out)}`); return { path: out, how: 'copied' }; }
  } catch (e) { log('warn', `Repair by copying failed for ${path.basename(file)}: ${(e as Error).message}`); }
  await fs.promises.rm(out, { force: true });
  const enc = await pickEncoder();
  try {
    await ffmpeg([...tolerant, '-map', '0:V:0', '-map', '0:a:0?', '-vf', "scale=w=-2:h='min(ih,1080)',format=nv12", ...encoderArgs(enc, 30),
      '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-movflags', '+faststart', '-y', out], 60 * 60_000);
    if (await playable(out)) { log('info', `Repaired ${path.basename(file)} by converting (${enc}) → ${path.basename(out)}`); return { path: out, how: 'converted' }; }
    throw new Error('FFmpeg finished, but there was no readable picture in the file to keep.');
  } catch (e) {
    await fs.promises.rm(out, { force: true });
    throw new Error(`No playable copy could be made. ${(e as Error).message}`);
  }
}
