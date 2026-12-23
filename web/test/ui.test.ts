import { describe, expect, it } from 'vitest';
import { rampColour } from '../src/engine/colour.ts';
import { lastBuses } from '../src/engine/lastBuses.ts';
import type { Timetable } from '../src/engine/types.ts';
import { clock, describe as sentence, type Reading } from '../src/ui/format.ts';
import { DEFAULT_VIEW, readLink, writeLink } from '../src/ui/link.ts';
import { connectionsOf, footpathsOf } from './toy.ts';

describe('clock', () => {
  it('reads service times past midnight', () => {
    expect([72_000, 84_600, 86_400, 90_600].map(clock)).toEqual([
      '8:00 pm', '11:30 pm', '12:00 am', '1:10 am',
    ]);
  });
});

describe('link', () => {
  it('survives a round trip', () => {
    const view = { lat: 12.9249, lon: 80.1166, mode: 'home' as const, maxTravel: 7200, step: 48 };
    expect(readLink(writeLink(view))).toEqual(view);
  });

  it.each(['', '#', '#lat=13', '#lat=1e1&lon=80.2', '#lat=13&lon=-80.2', '#time=20:03&max=91'])(
    'ignores what it cannot use: %s',
    (hash) => expect(readLink(hash)).toEqual(DEFAULT_VIEW),
  );
});

describe('sentence', () => {
  const reading: Reading = {
    mode: 'leave', depart: 81_000, maxTravel: 5400, walkable: 4,
    now: { stops: 50, areaKm2: 25 }, baseline: { stops: 100, areaKm2: 100 },
  };
  it('states time, stops, area and share', () => {
    expect(sentence(reading)).toBe(
      'At 10:30 pm you can reach 50 stops, 25 km², 25% of what you could at 8:00 pm.',
    );
  });
  it('says when no bus helps', () => {
    expect(sentence({ ...reading, now: { stops: 4, areaKm2: 2 } })).toContain('no bus from here');
  });
  it('leaves the share out when there is no baseline', () => {
    expect(sentence({ ...reading, baseline: { stops: 0, areaKm2: 0 } })).not.toContain('%');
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

describe('ramp', () => {
  it('only gets darker, so order survives without colour vision', () => {
    const light = Array.from({ length: 50 }, (_, i) => {
      const [r, g, b] = rampColour(i / 49);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    });
    expect(light.every((value, i) => i === 0 || value < light[i - 1])).toBe(true);
  });
});
