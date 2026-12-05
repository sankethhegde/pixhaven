// 1.2.0: choose a picture for behind the whole app, how blurred and how dark it is, or take it away (Home and Settings).
import { useState } from 'react';
import type { Settings } from '@shared/types';
import { chooseBackground, setBackground } from '../background';
import { Button, Icon } from './ui';

const nameOf = (p: string) => p.split(/[\\/]/).pop() ?? p;

export function BackgroundPicker({ settings, compact = false }: { settings: Settings; compact?: boolean }) {
  const bg = settings.background ?? { path: null, blur: 18, dim: 55 };
  const [note, setNote] = useState<string | null>(null);
  const choose = async () => {
    const s = await chooseBackground();
    setNote(s ? null : 'Choose a JPG, PNG, WEBP, GIF or BMP picture.');
  };
  return (
    <div className="space-y-3" data-testid="background-picker">
      <div className="flex items-center gap-3">
        <div className="h-14 w-20 shrink-0 rounded-lg border border-line bg-panel-2 bg-cover bg-center flex items-center justify-center text-muted"
          style={bg.path ? { backgroundImage: `url("clearup://img/${encodeURIComponent(bg.path)}")` } : undefined}>
          {!bg.path && <Icon name="image" size={20} />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">App background</div>
          <div className="text-xs text-muted truncate" title={bg.path ?? undefined}>{bg.path ? nameOf(bg.path) : 'None. Pick a photo to show behind PixHaven.'}</div>
        </div>
        <Button className="!h-8" onClick={() => void choose()}><Icon name="image" size={15} />{bg.path ? 'Change' : 'Choose picture'}</Button>
        {bg.path && <Button variant="ghost" className="!h-8" onClick={() => void setBackground({ path: null })} data-testid="background-remove">Remove</Button>}
      </div>
      {note && <div className="text-xs text-warn">{note}</div>}
      {bg.path && !compact && (
        <div className="grid grid-cols-2 gap-4">
          <label className="text-xs text-muted space-y-1">
            <span className="flex justify-between"><span>Blur</span><span className="tabular">{bg.blur} px</span></span>
            <input type="range" min={0} max={40} value={bg.blur} className="w-full" aria-label="Background blur"
              onChange={e => void setBackground({ blur: Number(e.target.value) })} />
          </label>
          <label className="text-xs text-muted space-y-1">
            <span className="flex justify-between"><span>Darken</span><span className="tabular">{bg.dim}%</span></span>
            <input type="range" min={0} max={90} value={bg.dim} className="w-full" aria-label="Background darkness"
              onChange={e => void setBackground({ dim: Number(e.target.value) })} />
          </label>
        </div>
      )}
    </div>
  );
}
