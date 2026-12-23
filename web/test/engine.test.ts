import { describe, expect, it } from 'vitest';
import { loadTimetable } from '../tools/load.ts';
import { clockTime, createEngine } from '../src/engine/reach.ts';
import { departureAt, STEP_COUNT, STEP_S } from '../src/engine/sweep.ts';
import type { Mode } from '../src/engine/types.ts';
import { distanceM, MAX_ACCESS_WALK_S, walkSeconds } from '../src/engine/walk.ts';

const timetable = loadTimetable('public/data');
const engine = createEngine(timetable);
const { lat, lon } = timetable.stops;
const CENTRAL = { lat: 13.0827, lon: 80.2757 };

describe('real timetable', () => {
  it('finds the same nearby stops as a full comparison', () => {
    const expected: number[] = [];
    for (let stop = 0; stop < lat.length; stop++) {
      const walk = walkSeconds(distanceM(CENTRAL, { lat: lat[stop], lon: lon[stop] }));
      if (walk <= MAX_ACCESS_WALK_S) expected.push(stop);
    }
    const found = engine.near(CENTRAL).map(({ stop }) => stop);
    expect(found.length).toBeGreaterThan(0);
    expect(found.sort((a, b) => a - b)).toEqual(expected);
  });

  it.each<Mode>(['leave', 'home'])('never gets earlier as the departure moves later: %s', (mode) => {
    // Leaving later can never get you anywhere sooner. The home equivalent is that a later
    // deadline never forces you to set off earlier. The long limit keeps the window from
    // hiding stops, except where the timetable itself ends.
    const maxTravel = 7200;
    let violations = 0;
    let compared = 0;
    let previous: Float64Array | undefined;
    for (let step = 0; step < STEP_COUNT; step++) {
      const depart = departureAt(step);
      const travel = engine.travel({ ...CENTRAL, mode, depart, maxTravel });
      const clock = travel.map((used) =>
        used === Infinity ? Infinity : clockTime(mode, depart, maxTravel, used),
      );
      previous?.forEach((before, stop) => {
        // An answer the neighbouring step should have found as well is a violation too.
        const lastDeadline = depart - STEP_S + maxTravel;
        if (mode === 'leave' && before === Infinity && clock[stop] <= lastDeadline) violations++;
        if (mode === 'home' && before !== Infinity && before >= depart && clock[stop] === Infinity) {
          violations++;
        }
        if (before === Infinity || clock[stop] === Infinity) return;
        compared++;
        if (clock[stop] < before) violations++;
      });
      previous = clock;
    }
    expect(compared).toBeGreaterThan(10_000);
    expect(violations).toBe(0);
  });

  it('reaches strictly fewer stops at 23:30 than at 20:00', () => {
    const count = (depart: number) =>
      engine
        .travel({ ...CENTRAL, mode: 'leave', depart, maxTravel: 5400 })
        .filter((used) => used !== Infinity).length;
    expect(count(84_600)).toBeLessThan(count(72_000));
  });

  it('returns nothing far from any stop', () => {
    const travel = engine.travel({
      lat: 13.05, lon: 80.45, mode: 'leave', depart: 72_000, maxTravel: 5400,
    });
    expect(travel.every((used) => used === Infinity)).toBe(true);
  });

  it('agrees with itself in both directions', () => {
    // If home mode says you can be at a stop until time L, a rider there at L must make it.
    const depart = 79_200;
    const maxTravel = 5400;
    const travel = engine.travel({ ...CENTRAL, mode: 'home', depart, maxTravel });
    const near = engine.near(CENTRAL);
    let checked = 0;
    for (let stop = 0; stop < travel.length && checked < 40; stop += 53) {
      if (travel[stop] === Infinity || near.some((walk) => walk.stop === stop)) continue;
      const latest = clockTime('home', depart, maxTravel, travel[stop]);
      const position = { lat: lat[stop], lon: lon[stop] };
      const forward = engine.travel({
        ...position, mode: 'leave', depart: latest, maxTravel: depart + maxTravel - latest,
      });
      const arrives = near.some(
        (walk) => latest + forward[walk.stop] + walk.seconds <= depart + maxTravel,
      );
      expect(arrives).toBe(true);
      checked++;
    }
    expect(checked).toBeGreaterThan(5);
  });
});
