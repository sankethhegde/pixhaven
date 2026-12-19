// 1.2.2 (PIX-5): who is in this video, from People Portfolio. When a label of the playing video is the name of a person
// in People Portfolio (read from its newest backup, see Settings → People Portfolio), their card shows here: photo,
// age, nationality, bio, their labels and links. Above "People in this video" in Theatre; under the details otherwise.
import { useEffect, useState } from 'react';
import type { MediaEntry, PortfolioPerson } from '@shared/types';
import { api } from '../api';
import { Icon } from './ui';
import * as T from '../tags';

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('');
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
const PLATFORM: Record<string, string> = { instagram: 'Instagram', reddit: 'Reddit', linkedin: 'LinkedIn', x: 'X', facebook: 'Facebook', youtube: 'YouTube', github: 'GitHub', website: 'Website', tiktok: 'TikTok' };

export function PortfolioPanel({ item }: { item: MediaEntry }) {
  // The video's labels, read from the library itself (again whenever labels change anywhere), so a label added a
  // moment ago in "Stars & labels" brings the person up straight away.
  const { version } = T.useTags();
  const [people, setPeople] = useState<PortfolioPerson[]>([]);
  useEffect(() => {
    let live = true;
    void (async () => {
      const [mine, all] = await Promise.all([api.tags.forFiles([T.ref(item)]), api.tags.labels()]);
      const ids = Object.values(mine.tags)[0]?.labels ?? [];
      const names = ids.map(id => all.find(l => l.id === id)?.name).filter((n): n is string => !!n);
      const p = names.length ? await api.portfolio.match(names) : [];
      if (live) setPeople(p);
    })().catch(() => live && setPeople([]));
    return () => { live = false; };
  }, [item.path, version]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!people.length) return null;
  return (
    <section className="space-y-3 py-3" data-testid="portfolio-panel" aria-label="From People Portfolio">
      <div className="flex items-baseline gap-2">
        <h2 className="text-sm font-semibold">From People Portfolio</h2>
        <span className="text-xs text-muted">matched by this video’s labels</span>
      </div>
      {people.map(p => <PersonCard key={p.id} p={p} />)}
    </section>
  );
}

function PersonCard({ p }: { p: PortfolioPerson }) {
  const [broken, setBroken] = useState(false);
  const facts = [p.age ? `${p.age} years` : null, p.nationality].filter(Boolean).join(' · ');
  return (
    <article className="rounded-xl border border-line bg-panel p-3 flex gap-4" data-portfolio-person={p.name}>
      <div className="w-24 h-28 shrink-0 rounded-lg overflow-hidden bg-accent-soft text-accent flex items-center justify-center text-2xl font-bold" title={p.photoNote ?? undefined}>
        {p.photo && !broken
          ? <img src={p.photo} alt={p.name} className="ph-img-handoff w-full h-full object-cover" onError={() => setBroken(true)} draggable={false} data-portfolio-photo />
          : <span data-portfolio-initials>{initials(p.name)}</span>}
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-baseline gap-2 flex-wrap">
          <h3 className="text-base font-semibold">{p.name}</h3>
          {facts && <span className="text-sm text-muted" data-testid="portfolio-facts">{facts}</span>}
        </div>
        {p.bio && <p className="text-sm text-fg/85 whitespace-pre-line line-clamp-4" data-testid="portfolio-bio">{p.bio}</p>}
        {p.labels.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {p.labels.map(l => <span key={l} className="px-2 py-0.5 rounded-full bg-panel-2 border border-line text-xs">{l}</span>)}
          </div>
        )}
        {p.links.length > 0 && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
            {p.links.map(l => (
              // Opens in the browser (https only, as everywhere in PixHaven).
              <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="text-accent hover:underline inline-flex items-center gap-1" title={l.url}>
                <Icon name="external" size={12} />{l.title || PLATFORM[l.platform] || host(l.url)}
              </a>
            ))}
          </div>
        )}
        {!p.photo && p.photoNote && <div className="text-[11.5px] text-muted">{p.photoNote}</div>}
      </div>
    </article>
  );
}
