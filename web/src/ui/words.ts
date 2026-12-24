import type { Leg, Ride } from '../engine/rides.ts';
import { clock } from './format.ts';
import { tidyName } from './places.ts';

const DAY_S = 86_400;
/** Roads are about this much longer than the straight line. The search for a rescue assumes the same. */
const ROAD = 1.4;
const COUNTS = ['Direct', 'One change', 'Two changes', 'Three changes'];

/** "9:30", but "12:30 am": a bare time after midnight could be read as noon. */
export const shortClock = (time: number) => (time < DAY_S ? clock(time).slice(0, -3) : clock(time));

/** Whole minutes until something, never less than none. A part of a minute counts as one. */
export const minutesUntil = (time: number, now: number) => Math.max(0, Math.ceil((time - now) / 60));

export function duration(minutes: number): string {
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  const part = (count: number, unit: string) => (count > 0 ? [`${count} ${unit}${count === 1 ? '' : 's'}`] : []);
  return [...part(hours, 'hour'), ...part(rest, 'minute')].join(' ') || '0 minutes';
}

/** For walks and rides, where a few seconds still take a minute. */
export const lasting = (seconds: number) => duration(Math.max(1, Math.ceil(seconds / 60)));

/** "3 km", for a straight line in metres. Only as exact as the guess behind it. */
export function roadDistance(metres: number): string {
  const km = (metres * ROAD) / 1000;
  return `${km < 2 ? Math.max(0.5, Math.round(km * 2) / 2) : Math.round(km)} km`;
}

/** "12:10, 12:40 and 1:20 am". Each half of the day is named once. */
export function clockList(times: number[]): string {
  const said = times.map((time, i) => {
    const next = times[i + 1];
    const [figures, half] = clock(time).split(' ');
    return next !== undefined && clock(next).endsWith(half) ? figures : `${figures} ${half}`;
  });
  return listOf(said);
}

export function listOf(items: string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/** The number on the front of the bus, without the variant that only the timetable uses. */
export const routeNumber = (route: string) => /^\S+/.exec(route)?.[0] ?? route;

export const changes = (ride: Ride) => COUNTS[ride.legs.length - 1] ?? `${ride.legs.length - 1} changes`;

/** "towards Broadway". */
export const bound = (leg: Leg) => `towards ${tidyName(leg.towards)}`;

const NEAR = /^Near /;
/** A place inside a sentence. Spots on the map are named "Near" some stop. */
export const placeName = (name: string) => name.replace(NEAR, '');
/** "at Broadway", or "near Broadway" for a spot on the map. */
export const atPlace = (name: string) => (NEAR.test(name) ? name.replace(NEAR, 'near ') : `at ${name}`);

/** "51A, then 570". */
export const buses = (legs: Leg[]) => legs.map((leg) => routeNumber(leg.route)).join(', then ');

export const stopCount = (hops: number) => `${hops} ${hops === 1 ? 'stop' : 'stops'}`;

/** "1 am", for the hour a time falls in. */
export const hourOf = (time: number) => clock(time).replace(/:\d\d/, '');

/** "2 am" for a timetable that ends at 2:00, or the exact time. */
export const endOf = (time: number) => clock(time).replace(':00', '');

interface Message {
  legs: Leg[];
  home: number;
  homeName: string;
  stopName: (stop: number) => string;
  /** Already travelling, or about to. */
  going: boolean;
}

/** What to tell someone who is waiting up. */
export function rideMessage({ legs, home, homeName, stopName, going }: Message): string {
  const [first, ...rest] = legs;
  const then = rest.map((leg) => `, then the ${routeNumber(leg.route)}`).join('');
  return (
    `${going ? "I'm on my way home." : "I'm going home by bus tonight."} ` +
    `Taking the ${routeNumber(first.route)} from ${stopName(first.from)} at ${clock(first.dep)}${then}, ` +
    `should be ${atPlace(homeName)} by ${clock(home)}.`
  );
}
