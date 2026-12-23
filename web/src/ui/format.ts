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

/** The headline as one sentence, for reading and for screen readers. */
export function describe(reading: Reading): string {
  const { mode, depart, maxTravel, now, baseline, walkable } = reading;
  const time = clock(depart);
  const stops = `${wholeNumber(now.stops)} ${now.stops === 1 ? 'stop' : 'stops'}`;
  if (now.stops <= walkable) {
    return mode === 'leave'
      ? `At ${time} no bus from here takes you beyond the ${stops} you can walk to.`
      : `Leaving at ${time}, only the ${stops} within a walk of home get you back in time.`;
  }
  const percent = percentOf(now, baseline);
  const share = percent === undefined ? '' : `, ${percent}% of what you could at 8:00 pm`;
  const reach = `${stops}, ${area(now.areaKm2)} km²${share}`;
  return mode === 'leave'
    ? `At ${time} you can reach ${reach}.`
    : `Leaving at ${time}, you can get home within ${maxTravel / 60} minutes from ${reach}.`;
}
