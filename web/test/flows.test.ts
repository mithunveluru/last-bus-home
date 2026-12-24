import { describe, expect, it } from 'vitest';
import type { Leg } from '../src/engine/rides.ts';
import { type Night, pressing, tonight, ways } from '../src/ui/choose.ts';
import { meetLink, readAddress, rideLink } from '../src/ui/link.ts';
import {
  clockList, duration, endOf, hourOf, lasting, minutesUntil, rideMessage, roadDistance, routeNumber, shortClock, stopCount,
} from '../src/ui/words.ts';
import type { RideHome } from '../src/worker/messages.ts';

const at = (hours: number, minutes = 0) => hours * 3600 + minutes * 60;

const leg = (dep: number, arr: number, more: Partial<Leg> = {}): Leg => ({
  route: '1', towards: 'End', from: 0, to: 1, dep, arr, hops: 3, path: [0, 1], walkSeconds: 0, ...more,
});
/** A ride of so many buses that leaves at `dep` and takes half an hour. */
function ride(dep: number, count = 1): RideHome {
  const each = 1800 / count;
  const legs = Array.from({ length: count }, (_, i) => leg(dep + i * each, dep + (i + 1) * each));
  return { leave: dep, legs, lastWalkSeconds: 0, home: dep + 1800, ifMissed: legs.map(() => undefined) } as RideHome;
}
const night = (rides: RideHome[]): Night => ({ rides, end: at(26), maxTravel: 5400 });

describe('addresses', () => {
  const [a, b] = [{ lat: 13.01, lon: 80.2 }, { lat: 12.9, lon: 80.1 }];

  it('reads back a shared ride, before and after midnight', () => {
    for (const time of [at(23, 20), at(25, 5)]) {
      expect(readAddress(rideLink(a, b, time))).toEqual({ view: 'ride', from: a, to: b, at: time });
    }
    expect(rideLink(a, b, at(25, 5))).toBe('#from=13.01000,80.20000&to=12.90000,80.10000&at=25:05');
  });

  it('reads back an invitation', () => {
    expect(readAddress(meetLink(a))).toEqual({ view: 'meet', place: a });
  });

  it.each([['', 'home'], ['#home', 'home'], ['#plan', 'plan'], ['#map', 'map']])('%s opens %s', (hash, view) =>
    expect(readAddress(hash)).toEqual({ view }));

  it.each(['#lat=13.05&lon=80.25&time=22:30&max=90', '#time=22:30', '#mode=home', '#lat=abc'])('%s is still the map', (hash) =>
    expect(readAddress(hash)).toEqual({ view: 'map' }));

  it.each([
    '#from=13,80.2&to=12.9,80.1',
    '#from=13,80.2&to=12.9,80.1&at=99:00',
    '#from=13,80.2&to=12.9,80.1&at=12:00',
    '#from=13,80.2&to=12.9,80.1&at=23:75',
    '#from=13,80.2&to=52.5,13.4&at=23:20',
    '#from=13,80.2,1&to=12.9,80.1&at=23:20',
    '#from=1e1,80.2&to=12.9,80.1&at=23:20',
    '#from=<script>alert(1)</script>&to=12.9,80.1&at=23:20',
    '#meet=NaN,NaN',
    '#meet=-13,80.2',
    '#meet=<img src=x onerror=alert(1)>',
    '#%E0%A4%A',
    '#javascript:alert(1)',
  ])('falls back to the front page for %s', (hash) => expect(readAddress(hash)).toEqual({ view: 'home' }));
});

describe('the rows of an evening', () => {
  const [early, direct, last, late] = [ride(at(21)), ride(at(22, 30)), ride(at(23), 2), ride(at(25, 20))];
  const all = night([early, ride(at(21, 30)), direct, last, late]);
  const rows = (now: number, of = all) => ways(tonight(of, now), now).map(({ ride: { leave }, role }) => [leave, role]);

  it('are the next ride, the last direct one and the last one', () => {
    expect(rows(at(20, 50))).toEqual([[early.leave, 'next'], [direct.leave, 'last direct'], [last.leave, 'last']]);
  });

  it('show a ride once when it is two of these', () => {
    expect(rows(at(22))).toEqual([[direct.leave, 'last direct'], [last.leave, 'last']]);
    expect(rows(at(22), night([early, ride(at(21, 45)), direct]))).toEqual([[direct.leave, 'last']]);
  });

  it('keep the same last bus all evening, and drop it once it has gone', () => {
    for (const now of [at(12), at(21), at(23)]) expect(tonight(all, now).last).toBe(last);
    expect(rows(at(23) + 1)).toEqual([]);
    expect(tonight(all, at(23) + 1).later).toEqual([late]);
  });

  it('leave out a next ride by day, when the timetable has not begun', () => {
    expect(rows(at(12)).map(([, role]) => role)).toEqual(['last direct', 'last']);
  });

  it('have no direct row when nothing is direct', () => {
    expect(rows(at(20), night([ride(at(21), 2), ride(at(22), 3)])).map(([, role]) => role)).toEqual(['next', 'last']);
  });

  it('never name a last bus when buses run on', () => {
    const on = night(Array.from({ length: 14 }, (_, i) => ride(at(20) + i * 1600)));
    const state = tonight(on, at(20));
    expect([state.last, state.lastDirect]).toEqual([undefined, undefined]);
    expect(state.runsPast).toBeDefined();
    expect(rows(at(20), on)).toHaveLength(3);
    expect(rows(at(20), on).every(([, role]) => role === 'next')).toBe(true);
  });

  it('press for the last direct ride or the last one, and no other', () => {
    expect(pressing(tonight(all, at(20, 55)), at(20, 55), 600)).toBeUndefined();
    expect(pressing(tonight(all, at(22, 20)), at(22, 20), 600)).toBe(direct);
    expect(pressing(tonight(all, at(22, 50)), at(22, 50), 600)).toBe(last);
  });
});

describe('wording', () => {
  it('says am after midnight, where a bare time could mislead', () => {
    expect([at(23, 48), at(24, 5)].map(shortClock)).toEqual(['11:48', '12:05 am']);
  });

  it('counts minutes and hours', () => {
    expect([0, 1, 42, 60, 68, 121].map(duration)).toEqual([
      '0 minutes', '1 minute', '42 minutes', '1 hour', '1 hour 8 minutes', '2 hours 1 minute',
    ]);
    expect([10, 60, 61].map(lasting)).toEqual(['1 minute', '1 minute', '2 minutes']);
    expect(minutesUntil(at(21), at(20, 59) + 30)).toBe(1);
    expect(minutesUntil(at(21), at(22))).toBe(0);
  });

  it('rounds roads to a kilometre, or to half of one when short', () => {
    expect([100, 800, 1400, 2100, 6500].map(roadDistance)).toEqual(['0.5 km', '1 km', '2 km', '3 km', '9 km']);
  });

  it('lists times and names each half of the day once', () => {
    expect(clockList([at(24, 4), at(24, 14), at(25, 5)])).toBe('12:04, 12:14 and 1:05 am');
    expect(clockList([at(23, 50), at(24, 5)])).toBe('11:50 pm and 12:05 am');
    expect(clockList([at(23, 50)])).toBe('11:50 pm');
  });

  it('shortens routes, hours and stops', () => {
    expect(['51A CT', 'M70', '19'].map(routeNumber)).toEqual(['51A', 'M70', '19']);
    expect([hourOf(at(25, 40)), endOf(at(26)), endOf(at(25, 58))]).toEqual(['1 am', '2 am', '1:58 am']);
    expect([1, 5].map(stopCount)).toEqual(['1 stop', '5 stops']);
  });

  it('writes a message with every bus in it', () => {
    const legs = [leg(at(23, 20), at(23, 30), { route: '7 X' }), leg(at(23, 34), at(23, 48), { route: '8', from: 1 })];
    const words = { legs, home: at(24, 5), homeName: 'Home Road', stopName: (stop: number) => `Stop ${stop}` };
    expect(rideMessage({ ...words, going: true })).toBe(
      "I'm on my way home. Taking the 7 from Stop 0 at 11:20 pm, then the 8, should be at Home Road by 12:05 am.",
    );
    expect(rideMessage({ ...words, going: false })).toMatch(/^I'm going home by bus tonight\. /);
  });
});
