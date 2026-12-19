// Home page theme switch: Light / Dark radio buttons (Settings also offers "System").
import { useEffect, useState } from 'react';
import type { Settings } from '@shared/types';
import { api } from '../api';
import { Icon, useGlide } from './ui';
import { themeWipe } from '../themeWipe';

const prefersDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

export function ThemeSwitch({ settings, onSettings }: { settings: Settings; onSettings: (s: Settings) => void }) {
  const [dark, setDark] = useState(prefersDark);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => setDark(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  // With "System", show whichever theme is in effect right now.
  const current = settings.theme === 'system' ? (dark ? 'dark' : 'light') : settings.theme;
  // 1.2.2: the new theme wipes in from the switch.
  const choose = (theme: 'light' | 'dark') => themeWipe(async () => onSettings(await api.setSettings({ theme })));
  const g = useGlide(current);

  return (
    <div ref={g.ref} role="radiogroup" aria-label="Theme" className="ph-glide inline-flex rounded-full border border-line bg-panel p-1 gap-1" style={{ ['--pill-top' as string]: '4px' }}>
      {g.pill('bg-accent-soft rounded-full')}
      {([['light', 'sun', 'Light'], ['dark', 'moon', 'Dark']] as const).map(([value, icon, label]) => (
        <label key={value} data-glide-on={current === value || undefined} className={`flex items-center gap-1.5 h-7 px-3 rounded-full text-sm font-medium cursor-pointer transition-colors
          ${current === value ? 'text-accent' : 'text-muted hover:text-fg'}`}>
          {/* onClick, not onChange: with "System" the matching radio already looks checked, and a click must still pin the choice. */}
          <input type="radio" name="theme" value={value} checked={current === value} onChange={() => {}} onClick={() => { if (settings.theme !== value) void choose(value); }} className="sr-only" />
          <Icon name={icon} size={15} />{label}
        </label>
      ))}
    </div>
  );
}
