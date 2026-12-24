import type { Rescue } from '../engine/rides.ts';
import type { Point } from '../engine/types.ts';
import type { Request, RescueFound, RidesHome } from '../worker/messages.ts';
import type { Night } from './choose.ts';

const USUAL_LIMIT_S = 5400;
/** Tried only when nothing comes back within the usual limit. */
const LONG_LIMIT_S = 7200;
const RESCUE_STALE_S = 60;
const KEPT = 12;

export interface Finder {
  /** The rides of the night, or nothing yet. Asks for them if nobody has. */
  night(from: Point, home: Point): Night | undefined;
  /** The best rescue known. Asks again when the last answer is a minute old, or none was given. */
  rescue(from: Point, home: Point, now: number): { rescue?: Rescue } | undefined;
  receive(message: RidesHome | RescueFound): void;
}

const keyOf = (from: Point, home: Point) => [from.lat, from.lon, home.lat, home.lon].join();

/** Asks the worker once for each pair of places, and calls `found` when an answer is in. */
export function createFinder(ask: (request: Request) => void, found: () => void): Finder {
  const nights = new Map<string, Night>();
  let search = { id: 0, key: '', started: 0, from: {} as Point, home: {} as Point, maxTravel: 0 };
  let help: { id: number; key: string; at: number; answer?: { rescue?: Rescue } } = { id: 0, key: '', at: 0 };

  function begin(from: Point, home: Point, maxTravel: number) {
    const { id, key, started } = search;
    const next = keyOf(from, home);
    search = { id: id + 1, key: next, started: next === key ? started : performance.now(), from, home, maxTravel };
    ask({ type: 'rides', id: search.id, from: { ...from }, home: { ...home }, maxTravel });
  }

  return {
    night(from, home) {
      const key = keyOf(from, home);
      const known = nights.get(key);
      if (!known && search.key !== key) begin({ lat: from.lat, lon: from.lon }, { lat: home.lat, lon: home.lon }, USUAL_LIMIT_S);
      return known;
    },

    rescue(from, home, now) {
      const key = keyOf(from, home);
      const same = help.key === key;
      if (!same || Math.abs(now - help.at) >= RESCUE_STALE_S) {
        help = { id: help.id + 1, key, at: now, answer: same ? help.answer : undefined };
        ask({
          type: 'rescue', id: help.id, now,
          from: { lat: from.lat, lon: from.lon }, home: { lat: home.lat, lon: home.lon },
        });
      }
      return help.answer;
    },

    receive(message) {
      if (message.type === 'rescue') {
        if (message.id !== help.id) return;
        help.answer = { rescue: message.rescue };
        found();
        return;
      }
      if (message.id !== search.id) return;
      const { key, started, from, home, maxTravel } = search;
      if (message.rides.length === 0 && maxTravel === USUAL_LIMIT_S) {
        begin(from, home, LONG_LIMIT_S);
        return;
      }
      performance.measure('rides', { start: started });
      nights.set(key, { rides: message.rides, end: message.end, maxTravel });
      const oldest = nights.keys().next().value;
      if (nights.size > KEPT && oldest !== undefined) nights.delete(oldest);
      search.key = '';
      found();
    },
  };
}
