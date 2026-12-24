// Sort photos by person: pick folder → scan → review people → dry run → apply → (undo).
import { useEffect, useRef, useState } from 'react';
import type { ApplyProgress, ApplyResult, FolderStatus, LearnPreview, LearnResult, ReviewData, ScanEstimate, ScanProgress, Settings, SortPlan } from '@shared/types';
import { api, errorText, fmtBytes, fmtDuration, isIn } from '../api';
import { Review } from '../components/Review';
import { roughly } from '../components/Combine';
import { Button, Icon, Notice, ProgressBar, Toggle } from '../components/ui';

type Step = 'pick' | 'scanning' | 'review' | 'dryrun' | 'applying' | 'done';

interface Props {
  settings: Settings;
  onSettings: (s: Settings) => void;
  initialFolder: string | null;
  onConsumedInitial: () => void;
  onUpscale: (paths: string[]) => void;
}

const base = (p: string) => p.split(/[\\/]/).pop() ?? p;
const dirName = (p: string) => p.replace(/[\\/][^\\/]*$/, '');
const short = (names: string[]) => names.slice(0, 8).map(n => `“${n}”`).join(', ') + (names.length > 8 ? ` and ${names.length - 8} more` : '');
const PHASE: Record<ScanProgress['phase'], string> = {
  listing: 'Looking for photos…', scanning: 'Finding faces', grouping: 'Grouping faces into people…',
  done: 'Done', cancelled: 'Cancelled', error: 'Error',
};

export function Sort({ settings, onSettings, initialFolder, onConsumedInitial, onUpscale }: Props) {
  const [step, setStep] = useState<Step>('pick');
  const [folder, setFolder] = useState<string | null>(null);
  const [status, setStatus] = useState<FolderStatus | null>(null);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [paused, setPaused] = useState(false);
  const [review, setReview] = useState<ReviewData | null>(null);
  const [plan, setPlan] = useState<SortPlan | null>(null);
  const [applyP, setApplyP] = useState<ApplyProgress | null>(null);
  const [result, setResult] = useState<ApplyResult | null>(null);
  const [undone, setUndone] = useState<{ restored: number; kept: { path: string; reason: string }[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<FolderStatus['reconciled']>(null);
  const [estimate, setEstimate] = useState<ScanEstimate | 'busy' | null>(null);
  const [learn, setLearn] = useState<LearnPreview | 'busy' | null>(null);          // 1.2.5: person folders to learn from
  const [learnOff, setLearnOff] = useState<Set<string>>(new Set());                // …the ones unticked
  const [learned, setLearned] = useState<LearnResult | null>(null);
  const folderRef = useRef<string | null>(null);

  useEffect(() => {
    const offs = [
      api.onSortProgress(p => { if (p.folder === folderRef.current) { setProgress(p); if (p.phase === 'error') { setError(p.error ?? 'Scan failed'); setStep('pick'); } } }),
      api.onSortScanned(async r => {
        if (!folderRef.current) return;
        if (r.cancelled) { setStep('pick'); refreshStatus(folderRef.current); return; }
        setLearned(r.learned ?? null);
        await loadReview(r.folderId);
      }),
      api.onApplyProgress(setApplyP),
    ];
    return () => offs.forEach(o => o());
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (initialFolder) { choose(initialFolder); onConsumedInitial(); } }, [initialFolder]); // eslint-disable-line react-hooks/exhaustive-deps

  async function refreshStatus(f: string): Promise<FolderStatus> {
    const st = await api.sort.status(f);
    setStatus(st);
    if (st.reconciled) setFound(st.reconciled);
    return st;
  }

  async function choose(f: string) {
    setError(null); setReview(null); setPlan(null); setResult(null); setUndone(null); setFound(null); setEstimate(null); setLearn(null); setLearned(null);
    if ((await api.pathKind(f)) !== 'folder') { setError('Please choose a folder.'); return; }
    folderRef.current = f; setFolder(f); setStep('pick');
    const st = await refreshStatus(f);
    // v2.4: a folder scanned or sorted before opens straight on its people, as it was left.
    if (st.folderId != null && st.people > 0 && !st.interrupted) await loadReview(st.folderId);
  }

  async function startScan() {
    if (!folder) return;
    setError(null); setLearned(null); setProgress({ folder, phase: 'listing', done: 0, total: 0, faces: 0, people: 0 }); setPaused(false);
    setStep('scanning');
    try { await api.sort.scan(folder); } catch (e) { setError(errorText(e)); setStep('pick'); }
  }

  /** 1.2.5 (PIX-20): folders the user already sorted, one per person. Shows what was found before anything is read. */
  async function findPersonFolders() {
    const f = folder ?? await api.openFolder('Choose the folder that holds your person folders');
    if (!f) return;
    if (f !== folder) { folderRef.current = f; setFolder(f); setStatus(null); void refreshStatus(f).catch(() => {}); }
    setError(null); setLearnOff(new Set()); setLearn('busy');
    try { const r = await api.sort.learnPreview(f); if (folderRef.current === f) setLearn(r); }
    catch (e) { setError(errorText(e)); setLearn(null); }
  }
  async function startLearn() {
    if (!learn || learn === 'busy') return;
    const dirs = learn.dirs.filter(d => !learnOff.has(d.dir)).map(d => d.dir);
    folderRef.current = learn.root; setFolder(learn.root);
    setError(null); setLearned(null); setProgress({ folder: learn.root, phase: 'listing', done: 0, total: 0, faces: 0, people: 0 }); setPaused(false);
    setStep('scanning');
    try { await api.sort.learn(learn.root, dirs); setLearn(null); } catch (e) { setError(errorText(e)); setStep('pick'); }
  }

  /** v2.8: how long the scan will take, measured on a few of this folder's photos before it starts. */
  async function estimateTime() {
    if (!folder) return;
    setError(null); setEstimate('busy');
    try { const e = await api.sort.estimate(folder); if (folderRef.current === folder) setEstimate(e); }
    catch (e) { setError(errorText(e)); setEstimate(null); }
  }

  async function loadReview(fid: number) {
    try { setReview(await api.sort.review(fid)); setStep('review'); } catch (e) { setError(errorText(e)); }
  }

  async function toPlan() {
    if (!review) return;
    setBusy(true); setError(null);
    try { setPlan(await api.sort.plan(review.folderId)); setStep('dryrun'); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }

  async function apply() {
    if (!plan) return;
    setError(null); setApplyP(null); setStep('applying');
    try { setResult(await api.sort.apply(plan.folderId)); setStep('done'); }
    catch (e) { setError(errorText(e)); setStep('dryrun'); }
  }

  async function finishInterrupted(sortId: number) {
    setError(null); setApplyP(null); setStep('applying');
    try { setResult(await api.sort.finish(sortId)); setStep('done'); } catch (e) { setError(errorText(e)); setStep('pick'); }
  }

  async function undo(sortId: number) {
    setError(null); setApplyP(null); setStep('applying');
    try {
      setUndone(await api.sort.undo(sortId)); setResult(null);
      setStep('done');
      if (folder) refreshStatus(folder);
    } catch (e) { setError(errorText(e)); setStep('pick'); }
  }

  const setSort = async (patch: Partial<Settings['sort']>) => onSettings(await api.setSettings({ sort: { ...settings.sort, ...patch } }));

  // ---------- pick ----------
  if (step === 'pick') {
    const last = status?.sorts.find(s => s.state === 'done');
    return (
      <Page title="Sort photos by person">
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="rounded-2xl border border-line bg-panel p-6 space-y-5">
          <div className="flex items-center gap-3">
            <div className="rounded-full p-3 bg-accent-soft text-accent"><Icon name="people" size={24} /></div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold">{folder ? base(folder) : 'Choose a folder of photos'}</div>
              <div className={`text-sm text-muted selectable ${folder ? 'truncate' : ''}`}>{folder ?? 'PixHaven makes one folder per person. You review everything before any file moves.'}</div>
            </div>
            <Button onClick={async () => { const f = await api.openFolder('Choose a folder of photos to sort'); if (f) choose(f); }}>
              <Icon name="folder" size={16} />{folder ? 'Change…' : 'Choose folder…'}
            </Button>
          </div>
          <label className="flex items-center gap-3 text-sm">
            <Toggle label="Include subfolders" checked={settings.sort.includeSubfolders} onChange={v => setSort({ includeSubfolders: v })} />
            Include subfolders <span className="text-muted">(folders made by earlier sorts are always skipped)</span>
          </label>
          <label className="flex items-center gap-3 text-sm">
            <Toggle label="Recommend low-resolution photos for upscaling" checked={settings.sort.suggestUpscale} onChange={v => setSort({ suggestUpscale: v })} />
            Recommend low-resolution photos for upscaling <span className="text-muted">(optional: listed in the review, with a button to upscale them)</span>
          </label>
          {status?.interrupted && (
            <Notice tone="warn">
              <div className="space-y-2">
                <div>The last sort of this folder was interrupted. Some photos may already be in person folders.</div>
                <div className="flex gap-2">
                  <Button className="h-8" variant="primary" onClick={() => finishInterrupted(status.interrupted!.id)}>Finish it</Button>
                  <Button className="h-8" onClick={() => undo(status.interrupted!.id)}>Undo it</Button>
                </div>
              </div>
            </Notice>
          )}
          {folder && status && status.folderId != null && status.scannedImages > 0 && (
            <div className="text-sm text-muted">
              Scanned before: {status.scannedImages} photos, {status.people} people
              {status.lastScan ? ` · ${new Date(status.lastScan).toLocaleString()}` : ''}.
              {last && <> Last sorted {new Date(last.created).toLocaleString()}.</>}
            </div>
          )}
          {estimate === 'busy' && <div className="rounded-xl border border-line p-4 text-sm text-muted">Counting the photos and timing a few of them on this computer…</div>}
          {estimate && estimate !== 'busy' && (
            <div className="rounded-xl border border-line p-4 space-y-1" data-scan-estimate>
              <div className="font-semibold">{estimate.toScan ? `Scan time: ${roughly(estimate.seconds)}` : 'Nothing new to scan'}</div>
              <div className="text-sm text-muted">
                {estimate.files.toLocaleString()} photos{estimate.toScan !== estimate.files ? `, ${estimate.toScan.toLocaleString()} new or changed to scan` : ''}
                {estimate.cloud ? ` · ${estimate.cloud.toLocaleString()} online-only (skipped)` : ''}
              </div>
              {estimate.toScan > 0 && (
                <div className="text-xs text-muted">
                  Finding faces {roughly(estimate.scanSeconds)} ({(estimate.msPerPhoto / 1000).toFixed(2)} s a photo{estimate.provider ? ` on ${/dml|gpu|cuda/i.test(estimate.provider) ? 'the graphics card' : 'the processor'}` : ''}, measured on {estimate.sampled} of your photos)
                  {' · '}grouping faces into people {roughly(estimate.groupSeconds)}.
                  You can pause or cancel any time; the next scan continues where it stopped.
                </div>
              )}
            </div>
          )}
          <div className="flex gap-2 flex-wrap">
            <Button className="h-10" disabled={!folder || estimate === 'busy'} onClick={() => void estimateTime()}><Icon name="calendar" size={16} />Estimate time</Button>
            <Button variant="primary" className="h-10" disabled={!folder || !!status?.interrupted} onClick={startScan}>
              <Icon name="sparkle" size={16} />{status?.scannedImages ? 'Scan for new photos' : 'Scan folder'}
            </Button>
            {status?.folderId != null && status.scannedImages > 0 && !status.interrupted && (
              <Button className="h-10" onClick={() => loadReview(status.folderId!)}>Review people</Button>
            )}
            {last && !status?.interrupted && <Button className="h-10" variant="danger" onClick={() => undo(last.id)}>Undo last sort</Button>}
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-panel p-6 space-y-4" data-testid="learn-card">
          <div className="flex items-center gap-3">
            <div className="rounded-full p-3 bg-accent-soft text-accent"><Icon name="folder" size={24} /></div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold">Already have a folder per person?</div>
              <div className="text-sm text-muted">PixHaven learns the people from your folders and their names. No photo is moved or changed.</div>
            </div>
            <Button disabled={learn === 'busy'} onClick={() => void findPersonFolders()} data-testid="learn-find"><Icon name="people" size={16} />Learn from sorted folders…</Button>
          </div>
          {learn === 'busy' && <div className="text-sm text-muted" role="status">Looking for person folders…</div>}
          {learn && learn !== 'busy' && !learn.dirs.length && <Notice tone="info">No folders with photos were found in “{base(learn.root)}”. Choose the folder that holds one folder per person.</Notice>}
          {learn && learn !== 'busy' && learn.dirs.length > 0 && (() => {
            const on = learn.dirs.filter(d => !learnOff.has(d.dir));
            return (
              <div className="space-y-3" data-testid="learn-list">
                <div className="flex items-center gap-2 text-sm">
                  <span>{learn.dirs.length} folder{learn.dirs.length === 1 ? '' : 's'} in “{base(learn.root)}”. Untick any that is not one person.</span>
                  <Button className="!h-7 ml-auto" variant="ghost" onClick={() => setLearnOff(new Set())}>All</Button>
                  <Button className="!h-7" variant="ghost" onClick={() => setLearnOff(new Set(learn.dirs.map(d => d.dir)))}>None</Button>
                </div>
                <div className="max-h-64 overflow-y-auto rounded-xl border border-line p-1">
                  {learn.dirs.map(d => (
                    <label key={d.dir} className="flex items-center gap-2.5 px-2.5 h-9 rounded-lg text-sm hover:bg-panel-2" data-learn-dir={d.name} style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 36px' }}>
                      <input type="checkbox" className="accent-[var(--color-accent)]" checked={!learnOff.has(d.dir)}
                        onChange={e => { const n = new Set(learnOff); if (e.target.checked) n.delete(d.dir); else n.add(d.dir); setLearnOff(n); }} />
                      <span className="truncate">{d.name}</span>
                      <span className="ml-auto shrink-0 text-xs text-muted">{d.photos.toLocaleString()} photo{d.photos === 1 ? '' : 's'}{d.known ? ' · known, new photos are added' : ''}</span>
                    </label>
                  ))}
                </div>
                <div className="flex items-center gap-3">
                  <Button variant="primary" className="h-10 shrink-0 whitespace-nowrap" disabled={!on.length || !!status?.interrupted} onClick={() => void startLearn()} data-testid="learn-start"><Icon name="check" size={16} />Learn {on.length === 1 ? '1 person' : `${on.length.toLocaleString()} people`}</Button>
                  <span className="text-xs text-muted">A photo with someone else you have a folder for is linked to them too: it shows in their folder in PixHaven, and as a shortcut in Explorer.</span>
                </div>
              </div>
            );
          })()}
        </div>
        <p className="text-xs text-muted leading-relaxed">
          Photos and face data never leave this computer. Nothing is moved until you press Apply after the dry run, and every sort can be undone.
          Face-match strictness, minimum face size and the “No faces” folder are in Settings.
        </p>
      </Page>
    );
  }

  // ---------- scanning ----------
  if (step === 'scanning') {
    const p = progress;
    const frac = p && p.total ? p.done / p.total : 0;
    return (
      <Page title={`Scanning ${folder ? base(folder) : ''}`}>
        <div className="rounded-2xl border border-line bg-panel p-6 space-y-4">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">{p ? PHASE[p.phase] : 'Starting…'}{paused ? ' (paused)' : ''}</span>
            <span className="text-muted tabular-nums">{p?.phase === 'scanning' && p.etaSeconds ? `about ${fmtDuration(p.etaSeconds)} left` : ''}</span>
          </div>
          <ProgressBar value={p?.phase === 'scanning' ? frac : p?.phase === 'listing' ? 0 : 1} />
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Photos scanned" value={p ? `${p.done} / ${p.total || '…'}` : '…'} />
            <Stat label="Faces found" value={String(p?.faces ?? 0)} />
            <Stat label={p?.phase === 'scanning' ? 'People so far (estimate)' : 'People'} value={String(p?.people ?? 0)} />
          </div>
          {p?.current && p.phase === 'scanning' && <div className="text-xs text-muted truncate">{p.current}</div>}
          <div className="flex gap-2">
            {p?.phase === 'scanning' && (
              <Button onClick={async () => { await api.sort.pause(!paused); setPaused(!paused); }}>{paused ? 'Resume' : 'Pause'}</Button>
            )}
            <Button variant="danger" onClick={() => api.sort.cancel()}>Cancel</Button>
          </div>
          <p className="text-xs text-muted">Progress is saved after every photo. If you cancel or close PixHaven, the next scan continues where this one stopped.</p>
        </div>
      </Page>
    );
  }

  // ---------- review ----------
  if (step === 'review' && review) {
    const people = review.people.filter(p => !p.unsorted).length;
    return (
      <Page title={`People in ${base(review.folder)}`} wide
        actions={<>
          <Button variant="ghost" onClick={() => setStep('pick')}><Icon name="back" size={16} />Back</Button>
          <Button onClick={startScan}><Icon name="sparkle" size={16} />Scan for new photos</Button>
          <Button variant="primary" disabled={busy || !review.people.length} onClick={toPlan}>Next: dry run</Button>
        </>}
        subtitle={`${review.scanned} photos · ${people} people · ${review.cantRecognise.length} couldn't recognise · ${review.noFaces.length} without faces`}>
        {error && <Notice tone="danger">{error}</Notice>}
        {found && (
          <Notice tone="info">
            {found.movedFrom && <div>This folder was sorted before as “{found.movedFrom}”, so its people are shown as they were.</div>}
            {found.folders.length > 0 && <div>Renamed person folders were recognised: {found.folders.map(f => `“${base(f.from)}” → “${base(f.to)}”`).join(', ')}.</div>}
            {found.photos > 0 && <div>{found.photos} photo{found.photos === 1 ? ' was' : 's were'} found at a new place.</div>}
          </Notice>
        )}
        {learned && (
          <Notice tone="info">
            <div data-testid="learned">
              <div>Learned {learned.people.length} {learned.people.length === 1 ? 'person' : 'people'} from {learned.people.length === 1 ? 'their folder' : 'their folders'}. No photo was moved.{learned.linked > 0 && ` ${learned.linked} photo${learned.linked === 1 ? ' is' : 's are'} linked to someone else too.`}</div>
              {learned.others > 0 && <div>{learned.others} other {learned.others === 1 ? 'person' : 'people'} in the photos {learned.others === 1 ? 'has' : 'have'} no folder of their own (shown as “Person …”).</div>}
              {learned.mixed.length > 0 && <div>Left out, as no one person stands out: {short(learned.mixed)}.</div>}
              {learned.noFaces.length > 0 && <div>Left out, as no clear face was found: {short(learned.noFaces)}.</div>}
            </div>
          </Notice>
        )}
        {!review.people.length && <Notice tone="info">No people were found in this folder. Try a lower minimum face size in Settings, or a looser face-match strictness.</Notice>}
        <Review data={review} onChanged={() => loadReview(review.folderId)} onUpscale={onUpscale} />
      </Page>
    );
  }

  // ---------- dry run ----------
  if (step === 'dryrun' && plan) {
    const byTarget = plan.targets.map(t => ({
      t, ops: plan.ops.filter(o => o.kind === 'move' && isIn(o.to, t.dir)),
      shown: plan.ops.filter(o => o.alsoIn?.some(a => a.dir.toLowerCase() === t.dir.toLowerCase())),
    }));
    const nothing = plan.counts.moves + plan.ops.filter(o => o.kind === 'tag').length === 0;
    return (
      <Page title="Dry run: nothing has moved yet" wide
        actions={<>
          <Button variant="ghost" onClick={() => setStep('review')}><Icon name="back" size={16} />Back</Button>
          <Button variant="primary" disabled={nothing} onClick={apply}>Apply</Button>
        </>}>
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Folders to create" value={String(plan.counts.folders)} />
          <Stat label="Photos to move" value={String(plan.counts.moves)} />
          <Stat label="Group photos (tagged, not copied)" value={String(plan.counts.tagged)} />
          <Stat label="Staying where they are" value={String(plan.counts.stays)} />
        </div>
        <div className="text-sm text-muted">
          Nothing is copied, so no extra disk space is used. A photo with several people moves once, to the folder of the
          person whose face is biggest in it; everyone in it is written into the photo as a tag, and the other people's
          folders show it too — in PixHaven on any computer, without setting anything up.
        </div>
        {nothing && <Notice tone="info">Everything is already sorted. There is nothing to move.</Notice>}
        <div className="rounded-xl border border-line bg-panel divide-y divide-[var(--border)]">
          {byTarget.map(({ t, ops, shown }) => (
            <details key={t.key} className="group">
              <summary className="flex items-center gap-3 px-4 h-11 cursor-pointer list-none">
                <Icon name="folder" size={16} className="text-muted" />
                <span className="font-medium">{base(t.dir)}</span>
                <span className="text-xs text-muted">{t.exists ? 'existing folder' : 'new folder'}</span>
                <span className="ml-auto text-xs text-muted">
                  {ops.length} moved{shown.length ? `, ${shown.length} shown from other folders` : ''}
                </span>
              </summary>
              <ul className="px-4 pb-3 text-xs space-y-1 max-h-64 overflow-auto">
                {ops.map((o, i) => (
                  <li key={i} className="flex gap-2 selectable">
                    <span className="w-12 shrink-0 font-medium">move</span>
                    <span className="truncate">{o.from} → {base(o.to)}{(o.people?.length ?? 0) > 1 ? `  (tagged: ${o.people!.join(', ')})` : ''}</span>
                  </li>
                ))}
                {shown.map((o, i) => (
                  <li key={`s${i}`} className="flex gap-2 selectable">
                    <span className="w-12 shrink-0 font-medium text-accent">tag</span>
                    <span className="truncate">{base(o.to)}, kept in “{base(dirName(o.to))}”</span>
                  </li>
                ))}
              </ul>
            </details>
          ))}
          {plan.stays.length > 0 && (
            <details>
              <summary className="flex items-center gap-3 px-4 h-11 cursor-pointer list-none">
                <Icon name="image" size={16} className="text-muted" /><span className="font-medium">Staying where they are</span>
                <span className="ml-auto text-xs text-muted">{plan.stays.length}</span>
              </summary>
              <ul className="px-4 pb-3 text-xs space-y-1 max-h-64 overflow-auto">
                {plan.stays.map(s => <li key={s.path} className="flex gap-2 selectable"><span className="truncate flex-1">{s.path}</span><span className="text-muted shrink-0">{s.reason}</span></li>)}
              </ul>
            </details>
          )}
        </div>
      </Page>
    );
  }

  // ---------- applying / undoing ----------
  if (step === 'applying') {
    const p = applyP;
    return (
      <Page title={p?.phase === 'undo' ? 'Undoing…' : 'Sorting…'}>
        <div className="rounded-2xl border border-line bg-panel p-6 space-y-3">
          <div className="text-sm font-medium">
            {!p ? 'Starting…' : p.phase === 'pass1' ? 'Moving photos' : p.phase === 'pass2' ? 'Moving group originals to “Group photos”' : p.phase === 'tagging' ? 'Writing the people into the photos' : p.phase === 'undo' ? 'Putting every file back' : 'Finishing…'}
          </div>
          <ProgressBar value={p && p.total ? p.done / p.total : 0} />
          <div className="text-xs text-muted truncate">{p?.current}</div>
          <p className="text-xs text-muted">Please keep PixHaven open. If it's interrupted, you can finish or undo it next time.</p>
        </div>
      </Page>
    );
  }

  // ---------- done ----------
  return (
    <Page title={undone ? 'Undo finished' : 'Photos sorted'}>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="rounded-2xl border border-line bg-panel p-6 space-y-4">
        {result && (
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Moved to person folders" value={String(result.moved)} />
            <Stat label="Group photos tagged for other people" value={String(result.tagged ?? 0)} />
          </div>
        )}
        {undone && <div className="text-sm">{undone.restored} changes reversed. The folder is back the way it was{undone.kept.length ? ', except for the items below' : ''}.</div>}
        {(result?.skipped.length || undone?.kept.length) ? (
          <Notice tone="warn">
            <div className="font-medium mb-1">{result ? `${result.skipped.length} photos were left in place:` : 'Kept:'}</div>
            <ul className="text-xs space-y-0.5 max-h-40 overflow-auto">
              {(result?.skipped ?? undone!.kept).slice(0, 100).map((s, i) => <li key={i} className="selectable">{base(s.path)}: {s.reason}</li>)}
            </ul>
          </Notice>
        ) : null}
        <div className="flex gap-2 flex-wrap">
          {folder && <Button onClick={() => api.openPath(folder)}><Icon name="folder" size={16} />Open folder</Button>}
          {result && <Button variant="danger" onClick={async () => { if (folder) { const st = await api.sort.status(folder); const s = st.sorts.find(x => x.state === 'done'); if (s) undo(s.id); } }}>Undo this sort</Button>}
          <Button variant="ghost" onClick={() => folder && choose(folder)}>Done</Button>
        </div>
      </div>
    </Page>
  );
}

function Page({ title, subtitle, actions, wide, children }: { title: string; subtitle?: string; actions?: React.ReactNode; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className="h-full overflow-auto p-8">
      <div className={`${wide ? 'max-w-6xl' : 'max-w-3xl'} mx-auto space-y-5`}>
        <div className="flex items-end gap-3 flex-wrap">
          <div className="mr-auto">
            <h1 className="text-2xl font-semibold">{title}</h1>
            {subtitle && <p className="text-sm text-muted mt-1">{subtitle}</p>}
          </div>
          {actions && <div className="flex gap-2">{actions}</div>}
        </div>
        {children}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-panel-2 px-4 py-3">
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-muted mt-0.5">{label}</div>
    </div>
  );
}
