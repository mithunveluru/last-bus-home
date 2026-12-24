import { firstDeparture, TRANSFER_BUFFER_S } from './scan.ts';
import type { Point, StopWalk, Timetable } from './types.ts';
import { distanceM } from './walk.ts';

/** One bus, from the stop where you board to the stop where you get off. */
export interface Leg {
  route: string;
  /** Where the bus is going, as the timetable names it. */
  towards: string;
  from: number;
  to: number;
  dep: number;
  arr: number;
  /** Stops ridden, counting the one where you get off. */
  hops: number;
  /** Every stop on the way, both ends included. For drawing, and for "your stop is next". */
  path: number[];
  /** Walk to this bus: from the start, or from the stop where the last bus was left. */
  walkSeconds: number;
}

export interface Ride {
  /** The latest moment to set off and still catch the first bus. */
  leave: number;
  legs: Leg[];
  /** Walk from the last stop to the door. */
  lastWalkSeconds: number;
  home: number;
}

/** More changes than this is not a ride anyone should be sent on at night. */
export const MAX_BUSES = 4;
/** With no ride home for this long, the evening is over and what follows is a night bus. */
export const NIGHT_GAP_S = 3600;
/** A simpler ride wins unless the other one is at least this much sooner. */
const WORTH_A_CHANGE_S = 900;

/** Finds the rides between two points. Pure: it holds the timetable and nothing else. */
export function createRides(timetable: Timetable, near: (point: Point) => StopWalk[]) {
  const { connections, footpaths, trips, routes, places, stops } = timetable;
  const { dep, arr, from, to, trip } = connections;
  const { offsets, targets, seconds } = footpaths;
  const stopCount = stops.lat.length;
  const tripCount = trips.route.length;

  /** The connections of each trip, in order. */
  const hopsOf: number[][] = Array.from({ length: tripCount }, () => []);
  for (let i = 0; i < dep.length; i++) hopsOf[trip[i]].push(i);

  // Kept between searches, because a night of rides takes hundreds of them.
  const layers = Array.from({ length: MAX_BUSES + 1 }, () => ({
    at: new Float64Array(stopCount),
    byBus: new Float64Array(stopCount),
    /** The connections that were boarded and left to be at a stop at that time. */
    on: new Int32Array(stopCount),
    off: new Int32Array(stopCount),
    boarded: new Int32Array(tripCount),
  }));

  /** The last bus of the best ride for each number of buses. */
  const finals: [number, number][] = Array.from({ length: MAX_BUSES + 1 }, () => [-1, -1]);
  /** The soonest a stop is reached with any number of buses, and the trips anyone is on. */
  const soonest = new Float64Array(stopCount);
  const riding = new Uint8Array(tripCount);

  function legOf(on: number, off: number, walkSeconds: number): Leg {
    const hops = hopsOf[trip[on]];
    const ridden = hops.slice(hops.indexOf(on), hops.indexOf(off) + 1);
    return {
      route: routes[trips.route[trip[on]]],
      towards: places[trips.destination[trip[on]]],
      from: from[on],
      to: to[off],
      dep: dep[on],
      arr: arr[off],
      hops: ridden.length,
      path: [from[on], ...ridden.map((hop) => to[hop])],
      walkSeconds,
    };
  }

  function footpath(a: number, b: number): number {
    if (a === b) return 0;
    for (let edge = offsets[a]; edge < offsets[a + 1]; edge++) if (targets[edge] === b) return seconds[edge];
    return 0;
  }

  /**
   * The earliest ride home for each number of buses, setting off at `depart`. The rules match
   * scan.ts: the same buffer, and walks between stops do not chain. `soonerThan` cuts the search
   * short: only rides that beat it, for that many buses or fewer, are of interest.
   */
  function search(
    starts: StopWalk[],
    ends: Map<number, number>,
    depart: number,
    maxTravel: number,
    soonerThan: number[],
  ): Ride[] {
    const deadline = depart + maxTravel;
    for (const layer of layers) {
      layer.at.fill(Infinity);
      layer.byBus.fill(Infinity);
      layer.boarded.fill(-1);
    }
    soonest.fill(Infinity);
    riding.fill(0);
    const walkTo = new Map<number, number>();
    for (const { stop, seconds: walk } of starts) {
      if (depart + walk < layers[0].at[stop]) {
        layers[0].at[stop] = depart + walk;
        soonest[stop] = depart + walk;
        walkTo.set(stop, walk);
      }
    }
    const best = soonerThan.map((time) => Math.min(time, deadline + 1));
    const bestStop = best.map(() => -1);
    const latest = Math.max(...best);

    for (let i = firstDeparture(dep, depart); i < dep.length && dep[i] < latest; i++) {
      // Most buses in the city are out of reach, so rule them out before looking at each count.
      if (!riding[trip[i]] && soonest[from[i]] + TRANSFER_BUFFER_S > dep[i]) continue;
      for (let buses = 1; buses <= MAX_BUSES; buses++) {
        const before = layers[buses - 1];
        const layer = layers[buses];
        if (layer.boarded[trip[i]] < 0) {
          if (before.at[from[i]] + TRANSFER_BUFFER_S > dep[i]) continue;
          layer.boarded[trip[i]] = i;
          riding[trip[i]] = 1;
        }
        const stop = to[i];
        if (arr[i] >= layer.byBus[stop] || arr[i] >= best[buses]) continue;
        const on = layer.boarded[trip[i]];
        layer.byBus[stop] = arr[i];
        const lastWalk = ends.get(stop);
        if (lastWalk !== undefined && arr[i] + lastWalk < best[buses]) {
          best[buses] = arr[i] + lastWalk;
          bestStop[buses] = i;
          // A ride with more buses has to beat this one.
          for (let more = buses + 1; more <= MAX_BUSES; more++) {
            if (best[more] >= best[buses]) [best[more], bestStop[more]] = [best[buses], -1];
          }
          finals[buses] = [on, i];
        }
        if (arr[i] < layer.at[stop]) {
          layer.at[stop] = arr[i];
          soonest[stop] = Math.min(soonest[stop], arr[i]);
          layer.on[stop] = on;
          layer.off[stop] = i;
        }
        for (let edge = offsets[stop]; edge < offsets[stop + 1]; edge++) {
          const next = targets[edge];
          if (arr[i] + seconds[edge] < layer.at[next]) {
            layer.at[next] = arr[i] + seconds[edge];
            soonest[next] = Math.min(soonest[next], layer.at[next]);
            layer.on[next] = on;
            layer.off[next] = i;
          }
        }
      }
    }

    return bestStop.flatMap((last, buses) => {
      if (last < 0) return [];
      const legs: Leg[] = [];
      let [on, off] = finals[buses];
      for (let layer = buses; layer >= 1; layer--) {
        const boardedAt = from[on];
        if (layer === 1) {
          legs.unshift(legOf(on, off, walkTo.get(boardedAt) ?? 0));
        } else {
          const { on: nextOn, off: nextOff } = layers[layer - 1];
          legs.unshift(legOf(on, off, footpath(to[nextOff[boardedAt]], boardedAt)));
          [on, off] = [nextOn[boardedAt], nextOff[boardedAt]];
        }
      }
      return [{
        leave: legs[0].dep - legs[0].walkSeconds - TRANSFER_BUFFER_S,
        legs,
        lastWalkSeconds: ends.get(to[last]) ?? 0,
        home: best[buses],
      }];
    });
  }
  const none = () => new Array<number>(MAX_BUSES + 1).fill(Infinity);
  const endsNear = (point: Point) => new Map(near(point).map(({ stop, seconds: walk }) => [stop, walk]));

  /**
   * Every ride worth taking after `earliest`, first to go first: none leaves sooner, arrives later
   * and has as many buses as another. Pauses between searches, so that a worker can do other things.
   */
  function* ridesInTurn(
    start: Point,
    home: Point,
    earliest: number,
    maxTravel: number,
  ): Generator<undefined, Ride[]> {
    const starts = near(start);
    const ends = endsNear(home);
    if (starts.length === 0 || ends.size === 0) return [];
    // Setting off only matters at the last moment for some bus nearby.
    const walks = new Map(starts.map(({ stop, seconds: walk }) => [stop, walk]));
    const moments = new Set<number>();
    for (let i = firstDeparture(dep, earliest); i < dep.length; i++) {
      const walk = walks.get(from[i]);
      if (walk !== undefined && dep[i] - walk - TRANSFER_BUFFER_S >= earliest) {
        moments.add(dep[i] - walk - TRANSFER_BUFFER_S);
      }
    }
    // Latest first, so that each search only has to find something sooner than what is known.
    const known = none();
    const rides: Ride[] = [];
    for (const moment of [...moments].sort((a, b) => b - a)) {
      for (const ride of search(starts, ends, moment, maxTravel, known)) {
        rides.push(ride);
        for (let more = ride.legs.length; more <= MAX_BUSES; more++) known[more] = Math.min(known[more], ride.home);
      }
      yield;
    }
    // Fewest buses first, so that a ride only gives way to one that is itself kept.
    const kept: Ride[] = [];
    for (const ride of rides.sort((a, b) => a.legs.length - b.legs.length)) {
      if (!kept.some((other) => simpler(other, ride))) kept.push(ride);
    }
    return kept.sort((a, b) => a.leave - b.leave || a.home - b.home);
  }

  function ridesHome(start: Point, home: Point, earliest: number, maxTravel: number): Ride[] {
    const turns = ridesInTurn(start, home, earliest, maxTravel);
    let turn = turns.next();
    while (!turn.done) turn = turns.next();
    return turn.value;
  }

  /** Whether a ride with fewer buses, leaving no sooner, gets home about as early. */
  function simpler(other: Ride, ride: Ride): boolean {
    return (
      other.legs.length < ride.legs.length &&
      other.leave >= ride.leave &&
      other.home <= ride.home + WORTH_A_CHANGE_S
    );
  }

  /** What to do if the change to leg `index` is missed: the soonest ride home from that stop. */
  function ifMissed(ride: Ride, index: number, home: Point, maxTravel: number): Ride | undefined {
    const { from: stop, dep: missed } = ride.legs[index];
    const found = search([{ stop, seconds: 0 }], endsNear(home), missed - TRANSFER_BUFFER_S + 1, maxTravel, none());
    return found.sort((a, b) => a.home - b.home || a.legs.length - b.legs.length)[0];
  }

  return { near, ridesInTurn, ridesHome, ifMissed, hopsOf, endsNear, legOf };
}

export type Rides = ReturnType<typeof createRides>;

export interface Evening {
  /** Rides up to the last one of the evening. */
  evening: Ride[];
  /** Rides after a long gap, in the small hours. */
  night: Ride[];
  last?: Ride;
  lastDirect?: Ride;
  /** Rides were still coming when the timetable ends, so `last` is not really the last. */
  runsOn: boolean;
}

/** Splits rides at the first long gap. `end` is the last departure the timetable holds. */
export function splitEvening(rides: Ride[], end: number): Evening {
  let latest = -Infinity;
  let cut = rides.length;
  for (const [i, ride] of rides.entries()) {
    if (latest !== -Infinity && ride.leave - latest > NIGHT_GAP_S) {
      cut = i;
      break;
    }
    latest = Math.max(latest, ride.leave);
  }
  const evening = rides.slice(0, cut);
  const last = evening.at(-1);
  return {
    evening,
    night: rides.slice(cut),
    last,
    lastDirect: evening.filter((ride) => ride.legs.length === 1).at(-1),
    runsOn: last !== undefined && end - last.leave < NIGHT_GAP_S,
  };
}

export interface Rescue {
  stop: number;
  /** Straight line from the rider. */
  metres: number;
  /** Direct buses home from there that a rider can still reach, first to go first. */
  rides: { leg: Leg; home: number }[];
}

/** An auto at 15 km/h over roads 1.4 times the straight line, and time to find one. */
const AUTO_S_PER_M = 1.4 / (15 / 3.6);
const FIND_AUTO_S = 300;
const RESCUE_M = 5000;
/** What each metre of auto is worth in time, so that a short hop beats a slightly sooner bus. */
const AUTO_COST_S_PER_M = 0.36;

/**
 * For someone whose last bus has gone: a stop a short auto ride away that still has a direct bus
 * home. Never one they could walk to, nor one that is most of the way home already.
 */
export function rescue(
  timetable: Timetable,
  rides: Rides,
  start: Point,
  home: Point,
  now: number,
): Rescue | undefined {
  const { stops, connections } = timetable;
  const ends = rides.endsNear(home);
  const at = (stop: number) => ({ lat: stops.lat[stop], lon: stops.lon[stop] });
  const limit = Math.min(RESCUE_M, distanceM(start, home) / 2);
  const walkable = new Set(rides.near(start).map(({ stop }) => stop));
  const away = new Map<number, number>();
  const found = new Map<number, Rescue>();

  for (const hops of rides.hopsOf) {
    // Where to get off: the stop that means being home soonest, walk included.
    const homeBy = (hop: number) => connections.arr[hop] + (ends.get(connections.to[hop]) ?? Infinity);
    const last = hops.reduce((a, b) => (homeBy(b) < homeBy(a) ? b : a));
    if (homeBy(last) === Infinity) continue;
    for (const hop of hops) {
      const stop = connections.from[hop];
      const metres = away.get(stop) ?? distanceM(start, at(stop));
      away.set(stop, metres);
      if (!walkable.has(stop) && metres <= limit && connections.dep[hop] >= now + FIND_AUTO_S + metres * AUTO_S_PER_M + TRANSFER_BUFFER_S) {
        const known = found.get(stop) ?? { stop, metres, rides: [] };
        const leg = rides.legOf(hop, last, 0);
        known.rides.push({ leg, home: leg.arr + (ends.get(leg.to) ?? 0) });
        found.set(stop, known);
      }
      if (hop === last) break;
    }
  }
  const cost = ({ metres, rides: list }: Rescue) =>
    Math.min(...list.map((ride) => ride.home)) + metres * AUTO_COST_S_PER_M;
  const best = [...found.values()].sort((a, b) => cost(a) - cost(b) || a.metres - b.metres)[0];
  best?.rides.sort((a, b) => a.leg.dep - b.leg.dep);
  return best;
}
