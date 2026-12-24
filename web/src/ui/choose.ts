import { FIRST_DEPARTURE_S } from '../engine/sweep.ts';
import { NIGHT_GAP_S, splitEvening } from '../engine/rides.ts';
import type { RideHome } from '../worker/messages.ts';

/** Every ride between two places in one night. */
export interface Night {
  rides: RideHome[];
  /** The last departure in the timetable. */
  end: number;
  maxTravel: number;
}

export type Role = 'next' | 'last direct' | 'last';

export interface Way {
  ride: RideHome;
  role: Role;
}

export interface Tonight {
  /** Rides of the evening that can still be caught. */
  left: RideHome[];
  /** Night buses that can still be caught. */
  later: RideHome[];
  /** The last ride of the evening, gone or not. Missing when nobody knows which one it is. */
  last?: RideHome;
  /** The last one without a change, unless that is not known either. */
  lastDirect?: RideHome;
  /** The last ride the timetable knows of, when rides run on to its end. */
  runsPast?: RideHome;
}

const ROWS = 3;

/** Sorts the whole night out for someone looking at it now. */
export function tonight({ rides, end }: Night, now: number): Tonight {
  // Split before looking at the clock, or the last bus would change as the evening went on.
  const { evening, night, last, lastDirect, runsOn } = splitEvening(rides, end) as {
    evening: RideHome[]; night: RideHome[]; last?: RideHome; lastDirect?: RideHome; runsOn: boolean;
  };
  const coming = (ride: RideHome) => ride.leave >= now;
  const directKnown = lastDirect && end - lastDirect.leave >= NIGHT_GAP_S;
  return {
    left: evening.filter(coming),
    later: night.filter(coming),
    last: runsOn ? undefined : last,
    lastDirect: directKnown && !runsOn ? lastDirect : undefined,
    runsPast: runsOn ? last : undefined,
  };
}

/** The few rides worth showing first: the next one, the last direct one and the last one. */
export function ways({ left, last, lastDirect }: Tonight, now: number): Way[] {
  if (!last) return left.slice(0, ROWS).map((ride) => ({ ride, role: 'next' }));
  const rows: Way[] = [];
  const add = (ride: RideHome | undefined, role: Role) => {
    if (ride && left.includes(ride) && !rows.some((row) => row.ride === ride)) rows.push({ ride, role });
  };
  add(last, 'last');
  add(lastDirect, 'last direct');
  // Before 8 pm the timetable here has not started, so its first ride is not the next one.
  if (now >= FIRST_DEPARTURE_S) add(left[0], 'next');
  return rows.sort((a, b) => a.ride.leave - b.ride.leave);
}

/** The ride a rider has to hurry for, if they have not picked one: the last direct one or the last. */
export function pressing({ left, last, lastDirect }: Tonight, now: number, within: number): RideHome | undefined {
  return [lastDirect, last].find((ride) => ride && left.includes(ride) && ride.leave - now <= within);
}
