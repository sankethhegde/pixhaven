// 1.2.2 (PIX-6): recommended videos on the watch page (Theatre: under the People Portfolio panel and "People in this
// video"; normal view: under the video's details). One ranked list from the same signals as "More like this" in full
// screen, plus the rating: the same people count most, then shared labels, then a similar name, and videos rated with
// stars come up (more so when rated like this one). Instant: everything is in memory already.
import { useEffect, useMemo, useState } from 'react';
import type { MediaEntry, MediaInfo } from '@shared/types';
import { api, fmtClock } from '../api';
import { Icon } from './ui';
import { Stars } from './Tags';
import { similarByName, words } from './MoreLikeThis';
import * as T from '../tags';

export interface Rec { i: number; score: number; why: string[]; kind: 'people' | 'label' | 'name' | 'rated' }

const isPerson = (name: string) => !/^person\s*\d+$/i.test(name.trim());

/** The ranking itself (exported for the tests). */
export function rank(o: {
  items: MediaEntry[]; index: number;
  people: { names: string[]; videos: Map<string, string[]> } | null;
  labelsOf: (e: MediaEntry) => number[]; starsOf: (e: MediaEntry) => number; labelName: (id: number) => string;
  max?: number;
}): Rec[] {
  const { items, index, people, labelsOf, starsOf, labelName } = o;
  const me = items[index];
  const at = new Map(items.map((e, i) => [e.path.toLowerCase(), i]));
  const c = new Map<number, { people: Set<string>; labels: Set<string>; name: string[]; nameScore: number }>();
  const get = (i: number) => { let x = c.get(i); if (!x) c.set(i, x = { people: new Set(), labels: new Set(), name: [], nameScore: 0 }); return x; };

  if (people) {
    for (const [p, names] of people.videos) { const i = at.get(p); if (i !== undefined && i !== index) names.forEach(n => get(i).people.add(n)); }
    for (const name of people.names.filter(isPerson)) {
      const need = words(name);
      if (!need.length) continue;
      items.forEach((e, i) => { if (i !== index && e.kind === 'video' && need.every(t => words(e.name).includes(t))) get(i).people.add(name); });
    }
  }
  const mine = new Set(labelsOf(me));
  if (mine.size) items.forEach((e, i) => {
    if (i === index || e.kind !== 'video') return;
    for (const l of labelsOf(e)) if (mine.has(l)) get(i).labels.add(labelName(l));
  });
  for (const h of similarByName(items, index, 60)) { const x = get(h.i); x.name = h.why; x.nameScore = h.score; }

  const myStars = starsOf(me);
  const out: Rec[] = [];
  for (const [i, x] of c) {
    const s = starsOf(items[i]);
    const rating = s ? s * 0.5 + (myStars && Math.abs(s - myStars) <= 1 ? 1 : 0) : 0;
    const score = x.people.size * 5 + x.labels.size * 3 + Math.min(4, x.nameScore) + rating;
    const kind: Rec['kind'] = x.people.size ? 'people' : x.labels.size ? 'label' : 'name';
    const why = [...x.people, ...[...x.labels].filter(Boolean).map(l => `#${l}`), ...(x.people.size || x.labels.size ? [] : x.name.map(w => `“${w}”`))];
    out.push({ i, score, why, kind });
  }
  // Then the best rated videos of the list (3 stars or more), after everything that has something in common.
  items.forEach((e, i) => { const s = starsOf(e); if (i !== index && e.kind === 'video' && s >= 3 && !c.has(i)) out.push({ i, score: s * 0.3 - 2, why: [`${s} stars`], kind: 'rated' }); });
  return out.sort((a, b) => b.score - a.score || a.i - b.i).slice(0, o.max ?? 12);
}

export function Recommended({ items, index, infos, onIndex }: { items: MediaEntry[]; index: number; infos: Map<string, MediaInfo>; onIndex: (i: number) => void }) {
  const item = items[index];
  const [people, setPeople] = useState<{ names: string[]; videos: Map<string, string[]> } | null>(null);
  const [, setTick] = useState(0);
  const tags = T.useTags();
  useEffect(() => {
    let live = true;
    setPeople(null);
    void api.videoFaces.related(item.path).then(r => {
      if (live) setPeople({ names: r.people.map(p => p.name), videos: new Map(r.videos.map(v => [v.path.toLowerCase(), v.people])) });
    }).catch(() => live && setPeople({ names: [], videos: new Map() }));
    return () => { live = false; };
  }, [item.path]);
  // Labels and stars of the whole list (the Up next list only loads what is on screen).
  // 1.2.4 (PIX-10): again only when the videos themselves differ, not each time the list is rebuilt.
  const videoKey = useMemo(() => items.filter(e => e.kind === 'video').map(e => e.path).join('|'), [items]);
  useEffect(() => { void T.loadFor(items.filter(e => e.kind === 'video').map(T.ref)); }, [videoKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const recs = useMemo(() => rank({
    items, index, people,
    labelsOf: e => T.tagsOf(e.path)?.labels ?? (e as { labels?: number[] }).labels ?? [],
    starsOf: e => T.tagsOf(e.path)?.stars ?? (e as { stars?: number }).stars ?? 0,
    labelName: id => tags.label(id)?.name ?? '',
  }), [items, index, people, tags.version]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const want = recs.map(h => items[h.i]).filter(e => !infos.get(e.path)?.thumb);
    if (!want.length) return;
    let live = true;
    api.lib.thumbs(want.map(T.ref)).then(ready => { for (const i of ready) infos.set(i.path, i); if (live && ready.length) setTick(t => t + 1); }).catch(() => {});
    return () => { live = false; };
  }, [recs]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!recs.length) return null;
  return (
    <section className="py-3" data-testid="recommended" aria-label="Recommended videos">
      <div className="flex items-baseline gap-2 mb-2">
        <h2 className="text-sm font-semibold">Recommended</h2>
        <span className="text-xs text-muted">same people, labels, rating and names</span>
      </div>
      <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(200px,1fr))]">
        {recs.map(h => {
          const e = items[h.i];
          const inf = infos.get(e.path);
          const stars = T.tagsOf(e.path)?.stars ?? 0;
          return (
            <button key={e.path} onClick={() => onIndex(h.i)} data-recommended={e.name} data-rec-kind={h.kind} title={e.path} className="group text-left min-w-0">
              <div className="relative aspect-video rounded-lg overflow-hidden bg-panel-2 flex items-center justify-center ring-1 ring-line group-hover:ring-accent transition" data-tilt>
                {inf?.thumb ? <img src={inf.thumb} alt="" className="ph-img-handoff w-full h-full object-cover" draggable={false} loading="lazy" /> : <Icon name="video" size={20} className="text-muted" />}
                {inf?.duration ? <span className="absolute bottom-1 right-1 text-[10.5px] px-1 rounded bg-black/75 text-white">{fmtClock(inf.duration)}</span> : null}
              </div>
              <div className="pt-1.5">
                <div className="text-[13px] font-medium leading-snug line-clamp-2 break-words">{e.name}</div>
                <div className="flex items-center gap-2 mt-0.5 min-w-0">
                  {stars > 0 && <Stars value={stars} size={10} />}
                  <span className="text-[11.5px] text-muted truncate">{h.why.join(' · ')}</span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
