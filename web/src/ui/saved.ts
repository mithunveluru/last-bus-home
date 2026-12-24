import type { Point } from '../engine/types.ts';
import { REGION } from './link.ts';

export interface SavedPlace extends Point {
  name: string;
}

const KEY = 'last-bus-home:home';

/** Home, kept on this device only. Storage can be full, blocked or edited, so nothing is trusted. */
export function savedHome(): SavedPlace | undefined {
  try {
    const { lat, lon, name } = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SavedPlace>;
    const { south, north, west, east } = REGION;
    if (typeof lat !== 'number' || typeof lon !== 'number' || typeof name !== 'string') return undefined;
    if (!(lat >= south && lat <= north && lon >= west && lon <= east)) return undefined;
    return { lat, lon, name: name.slice(0, 80) };
  } catch {
    return undefined;
  }
}

/** Some browsers refuse storage in private windows. */
export function canKeep(): boolean {
  try {
    localStorage.setItem(`${KEY}?`, '');
    localStorage.removeItem(`${KEY}?`);
    return true;
  } catch {
    return false;
  }
}

/** False when the browser would not keep it. The page still works, but should not promise to remember. */
export function saveHome({ lat, lon, name }: SavedPlace): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify({ lat, lon, name }));
    return true;
  } catch {
    return false;
  }
}

export function forgetHome(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was kept, so there is nothing to forget.
  }
}
