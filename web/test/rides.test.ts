import { describe, expect, it } from 'vitest';
import { createEngine } from '../src/engine/reach.ts';
import { createRides, NIGHT_GAP_S, rescue, type Ride, splitEvening } from '../src/engine/rides.ts';
import { TRANSFER_BUFFER_S } from '../src/engine/scan.ts';
import type { Point, Timetable } from '../src/engine/types.ts';
import { loadTimetable } from '../tools/load.ts';
import { connectionsOf, footpathsOf, type Hop, type Walk } from './toy.ts';

const HOUR = 3600;

/** Stops 0 to 5 in a line, 5 km apart, so that nobody walks between them unless a path says so. */
function toy(hops: Hop[], walks: Walk[] = []) {
  const trips = Math.max(...hops.map((hop) => hop[4])) + 1;
  const timetable: Timetable = {
    stops: {
      id: [...'abcdef'], name: [...'ABCDEF'],
      lat: Float64Array.from({ length: 6 }, (_, i) => 13 + i * 0.045), lon: new Float64Array(6).fill(80.2),
    },
    routes: Array.from({ length: trips }, (_, i) => `${i}X`),
    places: ['End'],
    trips: {
      route: Uint32Array.from({ length: trips }, (_, i) => i),
      origin: new Uint32Array(trips), destination: new Uint32Array(trips),
    },
    connections: connectionsOf(hops),
    footpaths: footpathsOf(6, walks),
  };
  const rides = createRides(timetable, createEngine(timetable).near);
  const at = (stop: number) => ({ lat: timetable.stops.lat[stop], lon: 80.2 });
  return { timetable, rides, at };
}
const shape = (list: Ride[]) => list.map((ride) => [ride.legs.map((leg) => leg.route).join('+'), ride.leave, ride.home]);

describe('ridesHome', () => {
  it('names the bus, the stops on the way and when to leave', () => {
    const { rides, at } = toy([[1000, 1100, 0, 1, 0], [1110, 1300, 1, 2, 0]]);
    const [ride] = rides.ridesHome(at(0), at(2), 0, HOUR);
    expect(ride).toMatchObject({ leave: 1000 - TRANSFER_BUFFER_S, home: 1300 });
    expect(ride.legs).toMatchObject([{ route: '0X', towards: 'End', dep: 1000, arr: 1300, hops: 2, path: [0, 1, 2] }]);
  });

  it('needs the buffer to change, and allows for the walk to another stop', () => {
    const late = toy([[1000, 1100, 0, 1, 0], [1159, 1300, 1, 2, 1]]);
    expect(late.rides.ridesHome(late.at(0), late.at(2), 0, HOUR)).toEqual([]);
    const walk = toy([[1000, 1100, 0, 1, 0], [1360, 1500, 3, 2, 1]], [[1, 3, 200]]);
    const [ride] = walk.rides.ridesHome(walk.at(0), walk.at(2), 0, HOUR);
    expect(ride.legs.map((leg) => leg.walkSeconds)).toEqual([0, 200]);
  });

  it('prefers a direct bus to one that is a little sooner with a change', () => {
    const { rides, at } = toy([
      [1000, 1100, 0, 1, 0], [1200, 1500, 1, 2, 1], [1010, 2000, 0, 2, 2],
    ]);
    expect(shape(rides.ridesHome(at(0), at(2), 0, HOUR))).toEqual([['2X', 950, 2000]]);
  });

  it('keeps a change that gets you home much sooner', () => {
    const { rides, at } = toy([
      [1000, 1100, 0, 1, 0], [1200, 1500, 1, 2, 1], [1010, 2900, 0, 2, 2],
    ]);
    expect(shape(rides.ridesHome(at(0), at(2), 0, HOUR))).toEqual([['0X+1X', 940, 1500], ['2X', 950, 2900]]);
  });

  it('leaves out rides longer than the limit', () => {
    const { rides, at } = toy([[1000, 9000, 0, 2, 0]]);
    expect(rides.ridesHome(at(0), at(2), 0, HOUR)).toEqual([]);
  });

  it('says what to do when a change is missed', () => {
    const { rides, at } = toy([
      [1000, 1100, 0, 1, 0], [1200, 1500, 1, 2, 1], [1800, 2100, 1, 2, 2],
    ]);
    const [ride] = rides.ridesHome(at(0), at(2), 0, HOUR);
    expect(rides.ifMissed(ride, 1, at(2), HOUR)).toMatchObject({ home: 2100, legs: [{ route: '2X' }] });
  });
});

describe('splitEvening', () => {
  const ride = (leave: number, buses = 1) => ({ leave, legs: Array(buses).fill({}), home: leave, lastWalkSeconds: 0 }) as Ride;
  it('ends the evening at the first long gap', () => {
    const { evening, night, last, lastDirect, runsOn } = splitEvening(
      [ride(0), ride(1000, 2), ride(1000 + NIGHT_GAP_S + 1)], 50_000,
    );
    expect([evening.length, night.length, last?.leave, lastDirect?.leave, runsOn]).toEqual([2, 1, 1000, 0, false]);
  });
  it('does not call a bus the last one when the timetable ends soon after', () => {
    expect(splitEvening([ride(0), ride(1000)], 1500).runsOn).toBe(true);
  });
  it('copes with no rides', () => expect(splitEvening([], 1500)).toMatchObject({ last: undefined, runsOn: false }));
});

describe('real timetable', () => {
  const timetable = loadTimetable('public/data');
  const engine = createEngine(timetable);
  const rides = createRides(timetable, engine.near);
  const { connections, footpaths } = timetable;
  const LIMIT = 5400;
  const T_NAGAR = { lat: 13.03467, lon: 80.23001 };
  const VELACHERY = { lat: 12.97583, lon: 80.22087 };
  const pairs: [string, Point, Point][] = [
    ['T. Nagar to Velachery', T_NAGAR, VELACHERY],
    ['Velachery to T. Nagar', VELACHERY, T_NAGAR],
    ['Central to Tambaram', { lat: 13.0827, lon: 80.2757 }, { lat: 12.9249, lon: 80.1166 }],
    ['Koyambedu to Adyar', { lat: 13.0674, lon: 80.2055 }, { lat: 13.0067, lon: 80.2571 }],
  ];

  it.each(pairs)('gives rides that can really be made: %s', (_, start, home) => {
    const list = rides.ridesHome(start, home, 72_000, LIMIT);
    expect(list.length).toBeGreaterThan(5);
    const startWalk = new Map(engine.near(start).map(({ stop, seconds }) => [stop, seconds]));
    const homeWalk = new Map(engine.near(home).map(({ stop, seconds }) => [stop, seconds]));
    for (const ride of list) {
      let ready = ride.leave;
      let stop = -1;
      for (const leg of ride.legs) {
        if (stop < 0) expect(leg.walkSeconds).toBe(startWalk.get(leg.from));
        else if (stop === leg.from) expect(leg.walkSeconds).toBe(0);
        else {
          const edges = [...footpaths.targets.slice(footpaths.offsets[stop], footpaths.offsets[stop + 1])];
          expect(footpaths.seconds[footpaths.offsets[stop] + edges.indexOf(leg.from)]).toBe(leg.walkSeconds);
        }
        expect(leg.dep).toBeGreaterThanOrEqual(ready + leg.walkSeconds + TRANSFER_BUFFER_S);
        // One trip in the timetable has to carry the rider all the way.
        const carried = rides.hopsOf.some((hops) => {
          const on = hops.findIndex((hop) => connections.from[hop] === leg.from && connections.dep[hop] === leg.dep);
          const off = hops[on + leg.hops - 1];
          return on >= 0 && off !== undefined && connections.to[off] === leg.to && connections.arr[off] === leg.arr;
        });
        expect(carried).toBe(true);
        expect(leg.path).toHaveLength(leg.hops + 1);
        ready = leg.arr;
        stop = leg.to;
      }
      expect(ride.home).toBe(ready + (homeWalk.get(stop) ?? NaN));
      expect(ride.home - ride.leave).toBeLessThanOrEqual(LIMIT);
    }
  }, 30_000);

  it.each(pairs)('misses no way home that the map would show: %s', (_, start, home) => {
    const list = rides.ridesHome(start, home, 72_000, LIMIT);
    const ends = engine.near(home);
    for (let depart = 72_000; depart <= 86_400; depart += 900) {
      const travel = engine.travel({ ...start, mode: 'leave', depart, maxTravel: LIMIT });
      const soonest = depart + Math.min(...ends.map(({ stop, seconds }) => travel[stop] + seconds));
      if (soonest > depart + LIMIT) continue;
      const found = Math.min(...list.filter((ride) => ride.leave >= depart).map((ride) => ride.home));
      // Simpler rides may take 15 minutes more. The map also counts a walk between stops before the last walk.
      expect(found - soonest).toBeLessThanOrEqual(1200);
    }
  }, 30_000);

  it('never walks someone to a rescue, or sends them past half way', () => {
    const found = rescue(timetable, rides, T_NAGAR, VELACHERY, 84_420);
    expect(found?.rides.length).toBeGreaterThan(0);
    expect(engine.near(T_NAGAR).some(({ stop }) => stop === found?.stop)).toBe(false);
    expect(found?.metres).toBeLessThan(3400);
    const times = found?.rides.map((ride) => ride.leg.dep) ?? [];
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times[0]).toBeGreaterThan(84_420 + 600);
  });
});
