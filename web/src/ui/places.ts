import type { Point } from '../engine/types.ts';
import { distanceM } from '../engine/walk.ts';

/** Somewhere a person would name, and the bus stops that serve it. */
export interface Place extends Point {
  name: string;
  /** Extra words people type for it. */
  alias: string;
  stops: number[];
  /** Tells apart places that share a name. */
  hint?: string;
}

/** Stops with one name that are this close together are the same place. */
const SAME_PLACE_M = 700;
const LANDMARK_RADIUS_M = 450;
/** More than the radius above, in degrees of latitude. Spares most stops the full sum. */
const NEARBY_DEG = 0.005;
/** A landmark this near the pin is not worth listing as somewhere to go. */
const TOO_NEAR_M = 1500;
/** Beyond this the nearest stop says little about where the pin is. */
const NEAR_M = 800;
const LISTED = 6;
const RESULTS = 7;

/** Familiar places, the stop that marks each, and other names for it. In order of preference. */
const LANDMARKS: [name: string, stop: string, alias: string][] = [
  ['T. Nagar', 'Thiyagarayanagar Terminus', 'Thyagaraya Nagar Pondy Bazaar'],
  ['Koyambedu', 'M.G.R.Koyambedu Bus Terminus', 'CMBT'],
  ['Adyar', 'Adyar Signal', ''],
  ['Velachery', 'Velachery', ''],
  ['Chennai Airport', 'Airport Metro', 'Meenambakkam Tirusulam'],
  ['Tambaram', 'Tambaram Railway Station', ''],
  ['Avadi', 'Avadi Bus Terminus', ''],
  ['Kilambakkam', 'Kilambakkam Bus Terminus', 'KCBT'],
  ['Chennai Central', 'Mgr Central Railway Station', 'MGR Central Railway Station'],
  ['Guindy', 'Guindy Railway Station', ''],
  ['Anna Nagar', 'Anna Nagar Roundtana', 'Roundana'],
  ['Sholinganallur', 'Shozhinganallur', 'OMR'],
  ['Porur', 'Porur Junction', ''],
  ['Broadway', 'Broadway', 'Parrys'],
  ['Thiruvanmiyur', 'Thiruvanmiyur Bus Stand', ''],
  ['Red Hills', 'Redhills Bus Terminus', ''],
  ['Marina Beach', 'Marina Beach', ''],
];

/** Repairs the spacing and capitals of names typed by many hands. Never used as markup. */
export function tidyName(raw: string): string {
  return raw
    .replace(/\b[A-Z]{4,}\b/g, (word) => word[0] + word.slice(1).toLowerCase())
    .replace(/\b([A-Z]),(?=[A-Z]\b)/g, '$1.')
    .replace(/\b([A-Z])[,.](?=[A-Z][a-z])/g, '$1. ')
    .replace(/\b(MGR|Mgr|Cmbt|Iit|Bsnl|Mmda|Icici|Lic|Gh|Eb)\b/g, (word) => word.toUpperCase())
    .replace(/ B\.T$/, ' Bus Terminus')
    .replace(/ Or /g, ' / ')
    .replace(/ (terminus|depot|salai|ground|stand)\b/g, (word) => word.slice(0, 2).toUpperCase() + word.slice(2));
}

/** How many letters a search may have wrong, or missing, or extra. */
const slips = (length: number) => (length < 5 ? 0 : length < 9 ? 1 : 2);

/** The fewest letters to change for `wanted` to become the start of `name`, or Infinity past `limit`. */
export function slipsToStart(wanted: string, name: string, limit: number): number {
  // Swapping, dropping or adding letters shifts the end of the match by `limit` at most.
  const width = Math.min(name.length, wanted.length + limit);
  let row = Array.from({ length: width + 1 }, (_, i) => i);
  for (let i = 1; i <= wanted.length; i++) {
    const next = [i];
    for (let j = 1; j <= width; j++) {
      const same = wanted[i - 1] === name[j - 1] ? 0 : 1;
      next.push(Math.min(row[j - 1] + same, row[j] + 1, next[j - 1] + 1));
    }
    if (Math.min(...next) > limit) return Infinity;
    row = next;
  }
  const fewest = Math.min(...row);
  return fewest <= limit ? fewest : Infinity;
}

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

interface Stops {
  names: string[];
  lat: Float64Array;
  lon: Float64Array;
}

export interface Gazetteer {
  /** Best matches for what someone typed, familiar places first. */
  search(query: string): Place[];
  /** Every familiar place that is not right here. */
  familiar(from: Point): Place[];
  /** Familiar places worth checking from here, nearest first. */
  suggested(from: Point): Place[];
  /** A readable name for a spot on the map. */
  describe(point: Point): string;
}

export function createGazetteer({ names, lat, lon }: Stops): Gazetteer {
  const at = (stop: number): Point => ({ lat: lat[stop], lon: lon[stop] });

  const landmarks = LANDMARKS.flatMap(([name, marker, alias]) => {
    const anchor = names.indexOf(marker);
    if (anchor < 0) return [];
    const centre = at(anchor);
    const stops = names.flatMap((_, stop) =>
      Math.abs(lat[stop] - centre.lat) < NEARBY_DEG &&
      distanceM(centre, at(stop)) <= LANDMARK_RADIUS_M
        ? [stop]
        : [],
    );
    return [{ name, alias, stops, ...centre }];
  });

  /** Built on the first search, because opening the page should not wait for it. */
  function buildIndex() {
    const byName = new Map<string, Place[]>();
    names.map(tidyName).forEach((name, stop) => {
      const known = byName.get(name) ?? [];
      const same = known.find((place) => distanceM(place, at(stop)) <= SAME_PLACE_M);
      if (same) same.stops.push(stop);
      else byName.set(name, [...known, { name, alias: '', stops: [stop], ...at(stop) }]);
    });

    return [...landmarks, ...[...byName.values()].flat()].map((place, order) => {
      const words = `${place.name} ${place.alias}`.split(/\s+/);
      return {
        place,
        order,
        whole: squash(place.name),
        // "nagar west" should find "Anna Nagar West", so match from the start of any word.
        tails: words.map((_, i) => squash(words.slice(i).join(' '))),
      };
    });
  }
  let index: ReturnType<typeof buildIndex> | undefined;

  function whereabouts(place: Place): string {
    const others = landmarks.filter((landmark) => landmark.name !== place.name);
    if (others.length === 0) return '';
    const away = (landmark: Place) => distanceM(place, landmark);
    return `near ${others.reduce((a, b) => (away(b) < away(a) ? b : a)).name}`;
  }

  const familiar = (from: Point) => landmarks.filter((place) => distanceM(from, place) > TOO_NEAR_M);

  return {
    search(query) {
      const wanted = squash(query);
      if (!wanted) return landmarks.slice(0, RESULTS);
      index ??= buildIndex();
      const entries = index;
      const exact = entries.some(({ whole, tails }) => [whole, ...tails].some((tail) => tail.startsWith(wanted)));
      const limit = slips(wanted.length);
      return entries
        .flatMap((entry) => {
          const known = entry.order < landmarks.length;
          let rank = 4;
          if (!exact) {
            // Place names have many spellings in English, so close ones count when none is exact.
            rank = Math.min(...entry.tails.map((tail) => slipsToStart(wanted, tail, limit)));
            return rank <= limit ? [{ ...entry, rank }] : [];
          }
          if (entry.whole.startsWith(wanted)) rank = known ? 0 : 2;
          else if (entry.tails.some((tail) => tail.startsWith(wanted))) rank = known ? 1 : 3;
          return rank < 4 ? [{ ...entry, rank }] : [];
        })
        .sort((a, b) => a.rank - b.rank || a.whole.length - b.whole.length || a.order - b.order)
        .slice(0, RESULTS)
        .map(({ place }, _, found) => {
          const shared = found.filter((other) => other.place.name === place.name).length > 1;
          return shared && !landmarks.includes(place) ? { ...place, hint: whereabouts(place) } : place;
        });
    },
    familiar,
    suggested(from) {
      return familiar(from)
        .slice(0, LISTED)
        .sort((a, b) => distanceM(from, a) - distanceM(from, b));
    },
    describe(point) {
      const known = landmarks.find((place) => distanceM(point, place) <= LANDMARK_RADIUS_M);
      if (known) return known.name;
      let nearest = 0;
      let metres = Infinity;
      names.forEach((_, stop) => {
        const away = distanceM(point, at(stop));
        if (away < metres) [nearest, metres] = [stop, away];
      });
      return metres <= NEAR_M ? `Near ${tidyName(names[nearest])}` : 'Pin on the map';
    },
  };
}
