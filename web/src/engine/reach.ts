import { scan, TRANSFER_BUFFER_S } from './scan.ts';
import type { Connections, Mode, Point, Query, StopWalk, Timetable } from './types.ts';
import { buildStopGrid } from './walk.ts';

/** Reversed time is `MIRROR_S - t`. Any value beyond the last arrival keeps it positive. */
const MIRROR_S = 200_000;

/** Runs the timetable backwards: every hop becomes a hop from its end to its start. */
export function mirror(forward: Connections): Connections {
  const count = forward.dep.length;
  const order = new Uint32Array(count).map((_, i) => i);
  order.sort((a, b) => forward.arr[b] - forward.arr[a] || a - b);
  const pick = (source: Uint32Array) => order.map((i) => source[i]);
  return {
    dep: pick(forward.arr).map((time) => MIRROR_S - time),
    arr: pick(forward.dep).map((time) => MIRROR_S - time),
    from: pick(forward.to),
    to: pick(forward.from),
    trip: pick(forward.trip),
  };
}

export interface Engine {
  /** Stops within the access walk of a point, nearest first. */
  near(point: Point): StopWalk[];
  /**
   * Seconds of the travel limit used up at each stop, or Infinity when out of reach.
   * "leave": time from setting off to being at the stop.
   * "home": time from the latest moment you can be at the stop to the arrival deadline.
   */
  travel(query: Query): Float64Array;
}

export function createEngine(timetable: Timetable): Engine {
  const { stops, connections, footpaths, trips } = timetable;
  const grid = buildStopGrid(stops.lat, stops.lon);
  let reversed: Connections | undefined;

  return {
    near: (point) => grid.near(point),
    travel(query) {
      const starts = grid.near(query);
      const tripCount = trips.route.length;
      let start = query.depart;
      let times: Float64Array;
      if (query.mode === 'leave') {
        const buffers = { board: TRANSFER_BUFFER_S, alight: 0 };
        times = scan(connections, footpaths, tripCount, starts, start, query.maxTravel, buffers);
      } else {
        reversed ??= mirror(connections);
        start = MIRROR_S - (query.depart + query.maxTravel);
        // Boarding in real time is alighting in reversed time, so the buffer changes sides.
        const buffers = { board: 0, alight: TRANSFER_BUFFER_S };
        times = scan(reversed, footpaths, tripCount, starts, start, query.maxTravel, buffers);
      }
      return times.map((time) => time - start);
    },
  };
}

/** Converts travel seconds to a clock time: arrival for "leave", latest departure for "home". */
export function clockTime(mode: Mode, depart: number, maxTravel: number, travel: number): number {
  return mode === 'leave' ? depart + travel : depart + maxTravel - travel;
}
