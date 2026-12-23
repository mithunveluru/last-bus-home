import { departureAt, STEP_COUNT, type StepStats } from '../engine/sweep.ts';
import type { Mode } from '../engine/types.ts';

const DAY_S = 86_400;
const HURRY_MIN = 30;

/** 84600 becomes "11:30 pm" and 91020 becomes "1:17 am". */
export function clock(serviceSeconds: number): string {
  const minutes = Math.floor((serviceSeconds % DAY_S) / 60);
  const hour = Math.floor(minutes / 60);
  const pad = String(minutes % 60).padStart(2, '0');
  return `${hour % 12 || 12}:${pad} ${hour < 12 ? 'am' : 'pm'}`;
}

/** Counts here stay below a lakh. The browser's own formatter takes 40 ms or more to start. */
export const wholeNumber = (value: number) =>
  String(Math.round(value)).replace(/\B(?=(\d{3})+$)/g, ',');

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

/** The answer in one plain sentence. The time is shown right above it. */
export function headline({ mode, now, baseline, walkable }: Reading): string {
  const leaving = mode === 'leave';
  if (now.stops <= walkable) {
    return leaving ? 'There is no bus to catch from here.' : 'No bus gets you home.';
  }
  const percent = percentOf(now, baseline);
  if (percent === undefined || now === baseline || percent === 100) {
    return `You can ${leaving ? 'reach' : 'get home from'} ${area(now.areaKm2)} km² of Chennai by bus.`;
  }
  if (percent > 100) {
    return leaving
      ? 'You can reach a little more than at 8 pm.'
      : 'You can get home from a little further out than at 8 pm.';
  }
  return `You can still ${leaving ? 'reach' : 'get home from'} ${percent}% of the area you could at 8 pm.`;
}

export function detail({ now, maxTravel }: Reading): string {
  const stops = `${wholeNumber(now.stops)} ${now.stops === 1 ? 'stop' : 'stops'}`;
  return `${stops}, ${area(now.areaKm2)} km², within ${maxTravel / 60} minutes including walking.`;
}

export interface Outlook {
  tone: 'good' | 'soon' | 'gone';
  /** The thing to act on. */
  main: string;
  more: string;
}

/** What to tell someone about one place. `steps` are the slider steps that work, in order. */
export function outlook(
  step: number,
  reachable: boolean,
  steps: number[],
  arrive: number | undefined,
  maxTravel: number,
): Outlook {
  const lastStep = steps.at(-1);
  if (lastStep === undefined) {
    return { tone: 'gone', main: 'Out of range', more: `Not within ${maxTravel / 60} min this evening` };
  }
  const midnight = lastStep === STEP_COUNT - 1;
  if (!reachable) {
    const next = steps.find((at) => at > step);
    return next === undefined
      ? { tone: 'gone', main: 'Too late', more: `Last chance was ${clock(departureAt(lastStep))}` }
      : { tone: 'gone', main: 'Not right now', more: `Next chance ${clock(departureAt(next))}` };
  }
  const left = (departureAt(lastStep) - departureAt(step)) / 60;
  const more = arrive === undefined ? 'You can get home' : `Arrive ${clock(arrive)}`;
  if (midnight) return { tone: 'good', main: more, more: 'Runs past midnight' };
  const main = `Leave by ${clock(departureAt(lastStep))}`;
  return left <= HURRY_MIN
    ? { tone: 'soon', main, more: left === 0 ? 'Last chance now' : `${left} minutes left` }
    : { tone: 'good', main, more };
}
