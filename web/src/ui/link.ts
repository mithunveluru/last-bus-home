import { departureAt, STEP_COUNT } from '../engine/sweep.ts';
import type { Trip } from '../worker/messages.ts';

export interface View extends Trip {
  step: number;
}

export const TRAVEL_LIMITS_S = [3600, 5400, 7200];

/** Chennai Central. */
export const DEFAULT_VIEW: View = {
  lat: 13.0827,
  lon: 80.2757,
  mode: 'leave',
  maxTravel: 5400,
  step: 0,
};

const IST_MIN = 330;

/** The pin stays in this box, and links that point outside it are ignored. */
export const REGION = { west: 79.6, south: 12.4, east: 80.7, north: 13.7 };

const decimal = (text: string | null) =>
  text !== null && /^\d{1,3}(\.\d{1,8})?$/.test(text) ? Number(text) : NaN;

const timeText = (step: number) => {
  const minutes = departureAt(step) / 60;
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
};

export function writeLink(view: View): string {
  const home = view.mode === 'home' ? '&mode=home' : '';
  return (
    `#lat=${view.lat.toFixed(5)}&lon=${view.lon.toFixed(5)}` +
    `&time=${timeText(view.step)}&max=${view.maxTravel / 60}${home}`
  );
}

/** The next slider step in Chennai, wherever the browser is, or 8 pm outside the evening. */
export function stepNow(now: Date): number {
  const minutes = (now.getTime() / 60_000 + IST_MIN) % (24 * 60);
  const step = Math.ceil((minutes - departureAt(0) / 60) / 5);
  return step > 0 ? step : 0;
}

/** Reads a shared link. Each part that is missing or invalid falls back to the default. */
export function readLink(hash: string, now: Date): View {
  const parts = new URLSearchParams(hash.replace(/^#/, ''));
  const view = { ...DEFAULT_VIEW, step: parts.has('time') ? 0 : stepNow(now) };
  const lat = decimal(parts.get('lat'));
  const lon = decimal(parts.get('lon'));
  if (lat >= REGION.south && lat <= REGION.north && lon >= REGION.west && lon <= REGION.east) {
    view.lat = lat;
    view.lon = lon;
  }
  const step = Array.from({ length: STEP_COUNT }, (_, i) => timeText(i)).indexOf(
    parts.get('time') ?? '',
  );
  if (step >= 0) view.step = step;
  const maxTravel = decimal(parts.get('max')) * 60;
  if (TRAVEL_LIMITS_S.includes(maxTravel)) view.maxTravel = maxTravel;
  if (parts.get('mode') === 'home') view.mode = 'home';
  return view;
}
