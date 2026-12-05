// 1.2.0: a picture behind the whole app. Set from the photo viewer, Home or Settings; the app shell hears about it through
// a window event, so pages far from it (the viewer) need no settings plumbing.
import type { AppBackground, Settings } from '@shared/types';
import { api } from './api';

/** Pictures Chromium can draw as a background (HEIC, RAW and TIFF cannot). */
export const canBeBackground = (p: string) => /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(p);

export const SETTINGS_EVENT = 'pixhaven:settings';

export async function setBackground(patch: Partial<AppBackground>): Promise<Settings> {
  const cur = (await api.getSettings()).background ?? { path: null, blur: 18, dim: 55 };
  const s = await api.setSettings({ background: { ...cur, ...patch } });
  window.dispatchEvent(new CustomEvent<Settings>(SETTINGS_EVENT, { detail: s }));
  return s;
}

/** Lets the user pick a picture; null when they cancel or pick one that cannot be shown. */
export async function chooseBackground(): Promise<Settings | null> {
  const [p] = await api.openImages();
  if (!p || !canBeBackground(p)) return null;
  return setBackground({ path: p });
}
