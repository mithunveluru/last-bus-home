import type { StepStats } from '../engine/sweep.ts';
import type { Mode } from '../engine/types.ts';

const DAY_S = 86_400;

/** 84600 becomes "11:30 pm" and 91020 becomes "1:17 am". */
export function clock(serviceSeconds: number): string {
  const minutes = Math.floor((serviceSeconds % DAY_S) / 60);
  const hour = Math.floor(minutes / 60);
  const pad = String(minutes % 60).padStart(2, '0');
  return `${hour % 12 || 12}:${pad} ${hour < 12 ? 'am' : 'pm'}`;
}

export const wholeNumber = (value: number) => Math.round(value).toLocaleString('en-IN');

export function area(km2: number): string {
  return km2 < 10 ? km2.toFixed(1) : wholeNumber(km2);
}

export function percentOf(now: StepStats, baseline: StepStats): number | undefined {
  return baseline.areaKm2 > 0 ? Math.round((now.areaKm2 / baseline.areaKm2) * 100) : undefined;
}

export function distance(metres: number): string {
  return metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`;
}

export interface Reading {
  mode: Mode;
  depart: number;
  maxTravel: number;
  now: StepStats;
  baseline: StepStats;
  walkable: number;
}

/** The answer in one plain sentence. */
export function headline({ mode, depart, now, baseline, walkable }: Reading): string {
  const time = clock(depart);
  const leaving = mode === 'leave';
  if (now.stops <= walkable) {
    return leaving ? `At ${time} there is no bus to catch from here.` : `Set off at ${time} and no bus gets you home.`;
  }
  const percent = percentOf(now, baseline);
  if (percent === undefined || now === baseline || percent === 100) {
    return leaving
      ? `At ${time} you can reach ${area(now.areaKm2)} km² of Chennai by bus.`
      : `Set off at ${time} and you can get home from ${area(now.areaKm2)} km² of Chennai.`;
  }
  if (percent > 100) {
    return leaving
      ? `At ${time} you can reach a little more than at 8 pm.`
      : `Set off at ${time} and you can get home from a little further out than at 8 pm.`;
  }
  return leaving
    ? `At ${time} you can reach ${percent}% of the area you could at 8 pm.`
    : `Set off at ${time} and you can get home from ${percent}% of the area you could at 8 pm.`;
}

export function detail({ now, maxTravel }: Reading): string {
  const stops = `${wholeNumber(now.stops)} ${now.stops === 1 ? 'stop' : 'stops'}`;
  return `${stops} and ${area(now.areaKm2)} km² within ${maxTravel / 60} minutes, walking included.`;
}
