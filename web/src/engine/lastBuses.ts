import { TRANSFER_BUFFER_S } from './scan.ts';
import type { Mode, StopWalk, Timetable } from './types.ts';

export interface LastBus {
  time: number;
  route: string;
  /** Where the bus is going in "leave" mode, or where it came from in "home" mode. */
  place: string;
  stop: string;
  walkSeconds: number;
}

/**
 * The final bus of each route and direction at stops near the pin: departures when leaving,
 * arrivals when going home. Latest first.
 */
export function lastBuses(timetable: Timetable, near: StopWalk[], mode: Mode): LastBus[] {
  const { stops, routes, places, trips, connections } = timetable;
  const walk = new Map(near.map(({ stop, seconds }) => [stop, seconds]));
  const [stopOf, timeOf, endOf] =
    mode === 'leave'
      ? [connections.from, connections.dep, trips.destination]
      : [connections.to, connections.arr, trips.origin];

  const best = new Map<string, LastBus>();
  for (let i = 0; i < stopOf.length; i++) {
    const walkSeconds = walk.get(stopOf[i]);
    if (walkSeconds === undefined) continue;
    const trip = connections.trip[i];
    const route = routes[trips.route[trip]];
    const place = places[endOf[trip]];
    const key = JSON.stringify([route, place]);
    const known = best.get(key);
    const time = timeOf[i];
    if (known && (known.time > time || (known.time === time && known.walkSeconds <= walkSeconds))) {
      continue;
    }
    best.set(key, { time, route, place, stop: stops.name[stopOf[i]], walkSeconds });
  }
  return [...best.values()].sort((a, b) => b.time - a.time || a.walkSeconds - b.walkSeconds);
}

/** Whether someone setting off now can still be at the stop in time. */
export function canCatch(bus: LastBus, mode: Mode, depart: number): boolean {
  return bus.time >= (mode === 'leave' ? depart + bus.walkSeconds + TRANSFER_BUFFER_S : depart);
}
