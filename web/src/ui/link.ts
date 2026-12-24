import { departureAt, STEP_COUNT } from '../engine/sweep.ts';
import type { Point } from '../engine/types.ts';
import type { Trip } from '../worker/messages.ts';
import { stepNow } from './tonight.ts';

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

/** The pin stays in this box, and links that point outside it are ignored. */
export const REGION = { west: 79.6, south: 12.4, east: 80.7, north: 13.7 };

const decimal = (text: string | null) =>
  text !== null && /^\d{1,3}(\.\d{1,8})?$/.test(text) ? Number(text) : NaN;

const inRegion = ({ lat, lon }: Point) =>
  lat >= REGION.south && lat <= REGION.north && lon >= REGION.west && lon <= REGION.east;

const hoursAndMinutes = (time: number) => {
  const minutes = Math.floor(time / 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
};
const timeText = (step: number) => hoursAndMinutes(departureAt(step));

/** The time is only written once someone has chosen one. Otherwise the link would open on an old time. */
export function writeLink(view: View, chosen = true): string {
  const home = view.mode === 'home' ? '&mode=home' : '';
  return (
    `#lat=${view.lat.toFixed(5)}&lon=${view.lon.toFixed(5)}` +
    `${chosen ? `&time=${timeText(view.step)}` : ''}&max=${view.maxTravel / 60}${home}`
  );
}

/** Reads a shared link. Each part that is missing or invalid falls back to the default. */
export function readLink(hash: string, now: Date): View {
  const parts = new URLSearchParams(hash.replace(/^#/, ''));
  const view = { ...DEFAULT_VIEW, step: parts.has('time') ? 0 : stepNow(now) };
  const lat = decimal(parts.get('lat'));
  const lon = decimal(parts.get('lon'));
  if (inRegion({ lat, lon })) {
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

/** What the address asks for. Anything that cannot be read is the front page. */
export type Address =
  | { view: 'home' | 'plan' | 'map' }
  | { view: 'ride'; from: Point; to: Point; at: number }
  | { view: 'meet'; place: Point };

const MAP_PARTS = ['lat', 'lon', 'time', 'max', 'mode'];
const DAY_ENDS_S = 29 * 3600;

function pointIn(part: string | null): Point | undefined {
  const [lat, lon, ...more] = (part ?? '').split(',').map(decimal);
  return more.length === 0 && inRegion({ lat, lon }) ? { lat, lon } : undefined;
}

function timeIn(part: string | null): number | undefined {
  const [, hours, minutes] = /^(\d\d):([0-5]\d)$/.exec(part ?? '') ?? [];
  const time = Number(hours) * 3600 + Number(minutes) * 60;
  return time >= departureAt(0) && time < DAY_ENDS_S ? time : undefined;
}

export function readAddress(hash: string): Address {
  const name = hash.replace(/^#/, '');
  if (name === 'plan' || name === 'map') return { view: name };
  const parts = new URLSearchParams(name);
  if (MAP_PARTS.some((part) => parts.has(part))) return { view: 'map' };
  const [from, to] = [pointIn(parts.get('from')), pointIn(parts.get('to'))];
  const at = timeIn(parts.get('at'));
  if (from && to && at !== undefined) return { view: 'ride', from, to, at };
  const place = pointIn(parts.get('meet'));
  return place ? { view: 'meet', place } : { view: 'home' };
}

const pointText = ({ lat, lon }: Point) => `${lat.toFixed(5)},${lon.toFixed(5)}`;

/** `at` is when the first bus leaves. It goes on past 24:00, like the timetable. */
export const rideLink = (from: Point, to: Point, at: number) =>
  `#from=${pointText(from)}&to=${pointText(to)}&at=${hoursAndMinutes(at)}`;

export const meetLink = (place: Point) => `#meet=${pointText(place)}`;
