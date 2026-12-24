import { STEP_COUNT } from './sweep.ts';
import type { Connections } from './types.ts';
import { distanceM } from './walk.ts';

/**
 * The bus network as a diagram. Stops close together, such as the two sides of a road, share a
 * hub, and a link joins two hubs that some bus runs between without calling anywhere else.
 */
export interface Network {
  /** The hub of each stop. */
  hubOf: Uint32Array;
  hubLat: Float64Array;
  hubLon: Float64Array;
  /** Ends of each link, as hubs. Direction is dropped. */
  from: Uint32Array;
  to: Uint32Array;
}

/** Stops in one square of this size are drawn as one point. */
export const HUB_M = 250;
/** Longer hops are expressways or gaps in the source, and would cut straight across the map. */
export const LONGEST_LINK_M = 3200;
/** A link that is never in reach from this pin. */
export const NEVER = -1;

const M_PER_DEGREE = 111_195;

/** The source has no road shapes, so links are straight and do not follow the road. */
export function networkOf(connections: Connections, lat: Float64Array, lon: Float64Array): Network {
  const shrink = Math.cos(((lat[0] ?? 0) * Math.PI) / 180);
  const hubs = new Map<string, number>();
  const sums: { lat: number; lon: number; stops: number }[] = [];
  const hubOf = Uint32Array.from(lat, (_, stop) => {
    const row = Math.round((lat[stop] * M_PER_DEGREE) / HUB_M);
    const column = Math.round((lon[stop] * M_PER_DEGREE * shrink) / HUB_M);
    const key = `${row},${column}`;
    let hub = hubs.get(key);
    if (hub === undefined) {
      hub = sums.push({ lat: 0, lon: 0, stops: 0 }) - 1;
      hubs.set(key, hub);
    }
    sums[hub].lat += lat[stop];
    sums[hub].lon += lon[stop];
    sums[hub].stops++;
    return hub;
  });
  const hubLat = Float64Array.from(sums, (sum) => sum.lat / sum.stops);
  const hubLon = Float64Array.from(sums, (sum) => sum.lon / sum.stops);

  const seen = new Set<number>();
  const from: number[] = [];
  const to: number[] = [];
  for (let i = 0; i < connections.from.length; i++) {
    const [one, other] = [hubOf[connections.from[i]], hubOf[connections.to[i]]];
    const [a, b] = one < other ? [one, other] : [other, one];
    const key = a * sums.length + b;
    if (a === b || seen.has(key)) continue;
    seen.add(key);
    const length = distanceM({ lat: hubLat[a], lon: hubLon[a] }, { lat: hubLat[b], lon: hubLon[b] });
    if (length > LONGEST_LINK_M) continue;
    from.push(a);
    to.push(b);
  }
  return { hubOf, hubLat, hubLon, from: Uint32Array.from(from), to: Uint32Array.from(to) };
}

/**
 * For each link, the last slider step at which both of its ends are in reach, or NEVER.
 * `reached` holds one byte per stop for step 0, then step 1 and so on, as the sweep sends it.
 */
export function lastSteps({ hubOf, hubLat, from, to }: Network, reached: Uint8Array): Int8Array {
  const hubCount = hubLat.length;
  const hubs = new Uint8Array(STEP_COUNT * hubCount);
  for (let step = 0; step < STEP_COUNT; step++) {
    hubOf.forEach((hub, stop) => {
      if (reached[step * hubOf.length + stop]) hubs[step * hubCount + hub] = 1;
    });
  }
  return Int8Array.from(from, (a, link) => {
    for (let step = STEP_COUNT - 1; step >= 0; step--) {
      if (hubs[step * hubCount + a] && hubs[step * hubCount + to[link]]) return step;
    }
    return NEVER;
  });
}
