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
  // 1.2.2 (PIX-3)
  { id: 'glass', name: 'Glass', note: 'Glassmorphism: frosted panels floating over soft colour.',
    swatch: { bg: 'radial-gradient(70% 90% at 10% 10%, #7a2a8f, transparent 60%), radial-gradient(60% 80% at 90% 20%, #1d5aa8, transparent 60%), radial-gradient(70% 70% at 70% 100%, #4b2ca8, transparent 60%), #0b0b1e', side: 'rgba(255,255,255,.07)', panel: 'rgba(255,255,255,.12)', accent: '#b49bff', text: '#f3f0ff', font: '"Manrope Variable"' } },
  { id: 'spatial', name: 'Spatial', note: 'Spatial UI: layers that float, with depth and a detached sidebar.',
    swatch: { bg: 'linear-gradient(180deg, #2a2f39, #0d0f13)', side: 'rgba(70,75,88,.8)', panel: 'rgba(80,85,98,.7)', accent: '#4aa8ff', text: '#f5f7fa', font: '"Segoe UI Variable Display"' } },
  { id: 'skeuo', name: 'Skeuomorphic', note: 'Paper, leather and stitching; raised buttons, pressed-in fields.',
    swatch: { bg: '#efe6d4', side: '#5a3d26', panel: '#fbf6ea', accent: '#2f6db5', text: '#3a2b1a', font: 'Georgia' } },
  { id: 'liquid', name: 'Liquid glass', note: 'Clear glass with bright edges and a sheen; pill-shaped buttons.',
    swatch: { bg: 'radial-gradient(60% 80% at 20% 20%, #0b4fb3, transparent 70%), radial-gradient(50% 70% at 85% 25%, #a8401f, transparent 70%), radial-gradient(70% 70% at 60% 100%, #0b7a63, transparent 70%), #05080f', side: 'rgba(255,255,255,.08)', panel: 'linear-gradient(135deg, rgba(255,255,255,.3), rgba(255,255,255,.05))', accent: '#5aa2ff', text: '#f2f6ff', font: '"Manrope Variable"' } },
  { id: 'maximal', name: 'Maximal', note: 'Loud colour, thick outlines, hard shadows and pattern.',
    swatch: { bg: 'radial-gradient(#ff3d7f 1.5px, transparent 2px) 0 0/12px 12px, #fff3c4', side: '#3d5afe', panel: '#ffffff', accent: '#ff2e7e', text: '#111111', font: '"Bricolage Grotesque Variable"' } },
];

export function LookPicker({ settings, onSettings, compact = false }: { settings: Settings; onSettings: (s: Settings) => void; compact?: boolean }) {
  const now = settings.look ?? 'lumen';
  const rail = (id: AppLook) => id !== 'darkroom' && id !== 'studio';
  const choose = async (look: AppLook) => { if (look !== now) onSettings(await api.setSettings({ look })); };
  return (
    <div role="radiogroup" aria-label="Look" className={`grid gap-3 ${compact ? 'grid-cols-3 xl:grid-cols-4' : 'grid-cols-2 sm:grid-cols-4'}`} data-testid="look-picker">
      {LOOKS.map(l => {
        const on = l.id === now;
        const s = l.swatch;
        return (
          <button key={l.id} role="radio" aria-checked={on} data-look-option={l.id} onClick={() => void choose(l.id)}
            className={`text-left rounded-xl border p-2 transition ${on ? 'border-accent ring-2 ring-accent/40 bg-accent-soft' : 'border-line bg-panel hover:border-muted/50'}`}>
            {/* a little picture of the look: sidebar, a heading, two cards */}
            <div className="aspect-[16/9] rounded-lg overflow-hidden flex" style={{ background: s.bg }} aria-hidden="true">
              <div className="h-full flex flex-col gap-1 p-1.5" style={{ background: s.side, width: rail(l.id) ? '14%' : '26%' }}>
                {[0, 1, 2, 3].map(i => <div key={i} className="h-1 rounded-full" style={{ background: i === 0 ? s.accent : s.text, opacity: i === 0 ? 0.9 : 0.25, width: rail(l.id) ? '100%' : `${80 - i * 10}%` }} />)}
              </div>
              <div className="flex-1 p-2 flex flex-col gap-1.5">
                <div style={{ color: s.text, fontFamily: s.font, fontWeight: 700, fontSize: l.id === 'darkroom' ? 15 : 11, lineHeight: 1 }}>{l.id === 'darkroom' ? '68,214' : l.id === 'studio' ? 'Home' : l.id === 'maximal' ? 'WOW!' : 'At a glance'}</div>
                <div className="flex-1 flex gap-1.5">
                  <div className="flex-1 rounded" style={{ background: s.panel, borderRadius: l.id === 'studio' ? 2 : l.id === 'liquid' || l.id === 'spatial' ? 9 : 5, border: l.id === 'maximal' ? '1.5px solid #111' : undefined, boxShadow: l.id === 'maximal' ? '2px 2px 0 #111' : undefined }}><div className="m-1.5 h-1 w-1/2 rounded-full" style={{ background: s.accent }} /></div>
                  <div className="flex-1 rounded" style={{ background: s.panel, borderRadius: l.id === 'studio' ? 2 : l.id === 'liquid' || l.id === 'spatial' ? 9 : 5, border: l.id === 'maximal' ? '1.5px solid #111' : undefined, boxShadow: l.id === 'maximal' ? '2px 2px 0 #111' : undefined }} />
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
