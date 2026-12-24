import { describe, expect, it } from 'vitest';
import { rampColour } from '../src/engine/colour.ts';
import { canCatch, lastBuses } from '../src/engine/lastBuses.ts';
import type { Timetable } from '../src/engine/types.ts';
import { clock, detail, headline, outlook, type Reading, wholeNumber } from '../src/ui/format.ts';
import { createCurve } from '../src/ui/curve.ts';
import { calendarFile } from '../src/ui/calendar.ts';
import { DEFAULT_VIEW, readLink, writeLink } from '../src/ui/link.ts';
import { dateOf, serviceNow, stepNow } from '../src/ui/tonight.ts';
import { connectionsOf, footpathsOf } from './toy.ts';

describe('clock', () => {
  it('reads service times past midnight', () => {
    expect([72_000, 84_600, 86_400, 90_600].map(clock)).toEqual([
      '8:00 pm', '11:30 pm', '12:00 am', '1:10 am',
    ]);
  });
});

describe('link', () => {
  const noon = new Date('2026-12-24T06:30:00Z');
  const late = new Date('2026-12-24T17:00:00Z');
  it('survives a round trip', () => {
    const view = { lat: 12.9249, lon: 80.1166, mode: 'home' as const, maxTravel: 7200, step: 48 };
    expect(readLink(writeLink(view), late)).toEqual(view);
  });

  it.each(['', '#', '#lat=13', '#lat=1e1&lon=80.2', '#lat=13&lon=-80.2', '#time=20:03&max=91'])(
    'ignores what it cannot use: %s',
    (hash) => expect(readLink(hash, noon)).toEqual(DEFAULT_VIEW),
  );
  it('leaves out a time nobody chose', () => {
    expect(writeLink(DEFAULT_VIEW, false)).toBe('#lat=13.08270&lon=80.27570&max=90');
  });
  it('opens at the present time unless the link gives one', () => {
    expect(readLink('', late).step).toBe(30);
    expect(readLink('#time=20:00', late).step).toBe(0);
  });
});

describe('headline', () => {
  const reading: Reading = {
    mode: 'leave', depart: 81_000, maxTravel: 5400, walkable: 4,
    now: { stops: 50, areaKm2: 25 }, baseline: { stops: 100, areaKm2: 100 },
  };
  it('compares the area with 8 pm', () => {
    expect(headline(reading)).toBe('You can still reach 25% of the area you could at 8 pm.');
    expect(headline({ ...reading, mode: 'home' })).toContain('get home from 25% of the area');
  });
  it('gives stops, area and limit underneath', () => {
    expect(detail(reading)).toBe('50 stops, 25 km², within 90 minutes including walking.');
  });
  it('says when no bus helps', () => {
    const stuck = { ...reading, now: { stops: 4, areaKm2: 2 } };
    expect(headline(stuck)).toContain('no bus to catch from here');
    expect(headline({ ...stuck, mode: 'home' })).toBe('No bus gets you home.');
  });
  it('gives the area when a share would mean nothing', () => {
    expect(headline({ ...reading, baseline: { stops: 0, areaKm2: 0 } })).toContain('25 km²');
    expect(headline({ ...reading, now: reading.baseline })).toContain('100 km²');
  });
  it('does not call more than 8 pm a loss', () => {
    expect(headline({ ...reading, now: { stops: 120, areaKm2: 110 } })).toContain('a little more');
  });
});

it('groups thousands', () => {
  expect([7, 999, 1492, 12_345.6].map(wholeNumber)).toEqual(['7', '999', '1,492', '12,346']);
});

describe('outlook', () => {
  const at = (step: number, reachable: boolean, ...steps: number[]) =>
    outlook(step, reachable, steps, reachable ? 81_000 : undefined, 5400);
  it('says when to leave, and warns in the last half hour', () => {
    expect(at(0, true, 39)).toEqual({ tone: 'good', main: 'Leave by 11:15 pm', more: 'Arrive 10:30 pm' });
    expect(at(33, true, 39)).toMatchObject({ tone: 'soon', more: '30 minutes left' });
    expect(at(39, true, 39)).toMatchObject({ tone: 'soon', more: 'Last chance now' });
  });
  it('separates too late, a gap in service and never', () => {
    expect(at(40, false, 39)).toMatchObject({ main: 'Too late', more: 'Last chance was 11:15 pm' });
    expect(at(30, false, 29, 32, 39)).toMatchObject({
      main: 'Not right now', more: 'Next chance 10:40 pm',
    });
    expect(at(30, false).main).toBe('Out of range');
  });
  it('does not promise a last time beyond the slider', () => {
    expect(at(48, true, 48)).toEqual({ tone: 'good', main: 'Arrive 10:30 pm', more: 'Runs past midnight' });
  });
});

describe('curve', () => {
  const heights = [10, 4, 4, 9, 2];
  it('passes through every value and never beyond its neighbours', () => {
    const curve = createCurve(heights);
    heights.forEach((height, i) => expect(curve.at(i)).toBeCloseTo(height));
    for (let i = 0; i < heights.length - 1; i++) {
      const [low, high] = [heights[i], heights[i + 1]].sort((a, b) => a - b);
      for (let t = 0; t <= 1; t += 0.05) {
        expect(curve.at(i + t)).toBeGreaterThanOrEqual(low - 1e-9);
        expect(curve.at(i + t)).toBeLessThanOrEqual(high + 1e-9);
      }
    }
  });
});

describe('stepNow', () => {
  it.each([
    ['2026-12-24T14:29:00Z', 0], ['2026-12-24T14:31:00Z', 1], ['2026-12-24T17:00:00Z', 30],
    ['2026-12-24T18:29:00Z', 48],
    // Half past midnight is still tonight, not 8 pm.
    ['2026-12-24T19:00:00Z', 48], ['2026-12-24T23:29:00Z', 48], ['2026-12-24T23:31:00Z', 0], ['2026-12-24T06:00:00Z', 0],
  ])('%s is step %i in Chennai', (now, step) => expect(stepNow(new Date(now))).toBe(step));
});

describe('serviceNow', () => {
  it('runs on past midnight', () => {
    expect(serviceNow(new Date('2026-12-24T16:30:00Z'))).toBe(79_200);
    expect(serviceNow(new Date('2026-12-24T19:00:00Z'))).toBe(88_200);
  });
  it('puts a bus after midnight on the right date from either side of it', () => {
    for (const now of ['2026-12-24T16:42:00Z', '2026-12-24T19:00:00Z']) {
      expect(dateOf(91_500, new Date(now)).toISOString()).toBe('2026-12-24T19:55:00.000Z');
    }
  });
});

describe('calendarFile', () => {
  const file = calendarFile({
    title: 'Leave for the 51A, last direct bus',
    notes: 'T. Nagar bus terminus; 10:50 pm\nHome by 11:23 pm. ' + 'தி. நகர் '.repeat(12),
    at: new Date('2026-12-24T17:20:00Z'),
    minutesBefore: 10,
    made: new Date('2026-12-24T16:42:00Z'),
  });
  it('has the time of the bus and an alert before it', () => {
    expect(file).toContain('\r\nDTSTART:20261224T172000Z\r\n');
    expect(file).toContain('\r\nTRIGGER:-PT10M\r\n');
  });
  it('escapes text, so a stop name cannot add lines of its own', () => {
    expect(file).toContain('SUMMARY:Leave for the 51A\\, last direct bus');
    expect(file).toContain('terminus\\; 10:50 pm\\nHome');
  });
  it('keeps every line within 75 bytes', () => {
    const longest = Math.max(...file.split('\r\n').map((line) => new TextEncoder().encode(line).length));
    expect(longest).toBeLessThanOrEqual(75);
  });
});

describe('lastBuses', () => {
  const timetable: Timetable = {
    stops: { id: ['a', 'b'], name: ['A', 'B'], lat: new Float64Array(2), lon: new Float64Array(2) },
    routes: ['1A', '2B'],
    places: ['East', 'West'],
    trips: {
      route: Uint32Array.of(0, 0, 1), origin: Uint32Array.of(1, 1, 0),
      destination: Uint32Array.of(0, 0, 1),
    },
    connections: connectionsOf([[100, 200, 0, 1, 0], [300, 400, 0, 1, 1], [250, 350, 0, 1, 2]]),
    footpaths: footpathsOf(2, []),
  };
  it('keeps the latest departure of each route', () => {
    const list = lastBuses(timetable, [{ stop: 0, seconds: 30 }], 'leave');
    expect(list.map((bus) => [bus.time, bus.route, bus.place])).toEqual([
      [300, '1A', 'East'], [250, '2B', 'West'],
    ]);
  });
  it('uses arrivals and origins when going home', () => {
    const list = lastBuses(timetable, [{ stop: 1, seconds: 30 }], 'home');
    expect(list.map((bus) => [bus.time, bus.route, bus.place])).toEqual([
      [400, '1A', 'West'], [350, '2B', 'East'],
    ]);
  });
});

it('leaves out a bus that goes before you could walk to it', () => {
  const bus = { time: 81_000, route: '1A', place: 'East', stop: 'A', walkSeconds: 300 };
  expect(canCatch(bus, 'leave', 81_000 - 360)).toBe(true);
  expect(canCatch(bus, 'leave', 81_000 - 359)).toBe(false);
  expect(canCatch(bus, 'home', 81_000)).toBe(true);
});

describe('ramp', () => {
  it('only gets lighter, so order survives without colour vision', () => {
    const light = Array.from({ length: 12 }, (_, i) => {
      const [r, g, b] = rampColour(i / 11);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    });
    expect(light.every((value, i) => i === 0 || value > light[i - 1])).toBe(true);
  });
});
