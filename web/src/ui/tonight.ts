import { departureAt, STEP_COUNT, STEP_S } from '../engine/sweep.ts';

const DAY_S = 86_400;
/** Chennai is always 5 h 30 min ahead of UTC, wherever the browser is. */
const IST_S = 19_800;
/** Until 5 am it is still last night, as far as anyone trying to get home is concerned. */
const NIGHT_ENDS_S = 5 * 3600;

/** The time in Chennai in seconds of the service day, which runs on past midnight to 29:00. */
export function serviceNow(now: Date): number {
  const clock = Math.floor(now.getTime() / 1000 + IST_S) % DAY_S;
  return clock < NIGHT_ENDS_S ? clock + DAY_S : clock;
}

/** The moment a service time falls on, for the evening that `now` belongs to. */
export function dateOf(service: number, now: Date): Date {
  const startOfDay = Math.floor(now.getTime() / 1000) - serviceNow(now);
  return new Date((startOfDay + service) * 1000);
}

/** The next slider step in Chennai: 8 pm by day, and midnight for the rest of the night. */
export function stepNow(now: Date): number {
  const step = Math.ceil((serviceNow(now) - departureAt(0)) / STEP_S);
  return Math.min(Math.max(step, 0), STEP_COUNT - 1);
}
