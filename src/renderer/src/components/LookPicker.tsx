// 1.2.1: how PixHaven looks, to suit the mood: Lumen, Darkroom or Studio. Each comes in light and dark (the Theme).
// The look changes the colours, the type, the sidebar and Home's layout; the rest of the app keeps its layout.
import type { AppLook, Settings } from '@shared/types';
import { api } from '../api';

export const LOOKS: { id: AppLook; name: string; note: string; swatch: { bg: string; side: string; panel: string; accent: string; text: string; font: string } }[] = [
  { id: 'lumen', name: 'Lumen', note: 'Calm indigo, an icon rail and a dashboard of cards.',
    swatch: { bg: '#0b0c1b', side: '#090a18', panel: '#13142a', accent: '#9d9bff', text: '#eef0ff', font: '"Manrope Variable"' } },
  { id: 'darkroom', name: 'Darkroom', note: 'Warm and editorial: big numbers and your newest photos up front.',
    swatch: { bg: '#15120f', side: '#110f0c', panel: '#1e1a16', accent: '#f2a541', text: '#f1e9de', font: '"Bricolage Grotesque Variable"' } },
  { id: 'studio', name: 'Studio', note: 'A clean tool: counts in the sidebar, totals on top, a wall of recent photos.',
    swatch: { bg: '#1c1d20', side: '#18191b', panel: '#232427', accent: '#5ad1e6', text: '#ececee', font: '"Geist Variable"' } },
];

export function LookPicker({ settings, onSettings, compact = false }: { settings: Settings; onSettings: (s: Settings) => void; compact?: boolean }) {
  const now = settings.look ?? 'lumen';
  const choose = async (look: AppLook) => { if (look !== now) onSettings(await api.setSettings({ look })); };
  return (
    <div role="radiogroup" aria-label="Look" className={`grid gap-3 ${compact ? 'grid-cols-3' : 'grid-cols-1 sm:grid-cols-3'}`} data-testid="look-picker">
      {LOOKS.map(l => {
        const on = l.id === now;
        const s = l.swatch;
        return (
          <button key={l.id} role="radio" aria-checked={on} data-look-option={l.id} onClick={() => void choose(l.id)}
            className={`text-left rounded-xl border p-2 transition ${on ? 'border-accent ring-2 ring-accent/40 bg-accent-soft' : 'border-line bg-panel hover:border-muted/50'}`}>
            {/* a little picture of the look: sidebar, a heading, two cards */}
            <div className="aspect-[16/9] rounded-lg overflow-hidden flex" style={{ background: s.bg }} aria-hidden="true">
              <div className="h-full flex flex-col gap-1 p-1.5" style={{ background: s.side, width: l.id === 'lumen' ? '14%' : '26%' }}>
                {[0, 1, 2, 3].map(i => <div key={i} className="h-1 rounded-full" style={{ background: i === 0 ? s.accent : s.text, opacity: i === 0 ? 0.9 : 0.25, width: l.id === 'lumen' ? '100%' : `${80 - i * 10}%` }} />)}
              </div>
              <div className="flex-1 p-2 flex flex-col gap-1.5">
                <div style={{ color: s.text, fontFamily: s.font, fontWeight: 700, fontSize: l.id === 'darkroom' ? 15 : 11, lineHeight: 1 }}>{l.id === 'darkroom' ? '68,214' : l.id === 'studio' ? 'Home' : 'At a glance'}</div>
                <div className="flex-1 flex gap-1.5">
                  <div className="flex-1 rounded" style={{ background: s.panel, borderRadius: l.id === 'studio' ? 2 : 5 }}><div className="m-1.5 h-1 w-1/2 rounded-full" style={{ background: s.accent }} /></div>
                  <div className="flex-1 rounded" style={{ background: s.panel, borderRadius: l.id === 'studio' ? 2 : 5 }} />
                </div>
              </div>
            </div>
            <div className="px-1 pt-2 pb-0.5">
              <div className="font-semibold text-sm flex items-center gap-2">{l.name}{on && <span className="text-[11px] font-medium text-accent">In use</span>}</div>
              {!compact && <div className="text-xs text-muted mt-0.5">{l.note}</div>}
            </div>
          </button>
        );
      })}
    </div>
  );
}
