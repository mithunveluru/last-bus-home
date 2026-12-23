/** Slider positions: 20:00 to 24:00 every five minutes. */
export const FIRST_DEPARTURE_S = 20 * 3600;
export const STEP_S = 300;
export const STEP_COUNT = 49;

export const departureAt = (step: number) => FIRST_DEPARTURE_S + step * STEP_S;

export interface StepStats {
  stops: number;
  areaKm2: number;
}

export function countReached(travel: Float64Array): number {
  let count = 0;
  for (const seconds of travel) if (seconds !== Infinity) count++;
  return count;
}
