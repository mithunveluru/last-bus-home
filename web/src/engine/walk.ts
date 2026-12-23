import type { Point, StopWalk } from './types.ts';

const EARTH_RADIUS_M = 6_371_000;
const RADIANS = Math.PI / 180;

/** 4.5 km/h along streets assumed 1.3 times longer than the straight line. */
export const WALK_M_PER_S = 4.5 / 3.6 / 1.3;
export const MAX_ACCESS_WALK_S = 600;

export function distanceM(a: Point, b: Point): number {
  const halfLat = Math.sin(((b.lat - a.lat) * RADIANS) / 2) ** 2;
  const halfLon = Math.sin(((b.lon - a.lon) * RADIANS) / 2) ** 2;
  const h = halfLat + Math.cos(a.lat * RADIANS) * Math.cos(b.lat * RADIANS) * halfLon;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

export function walkSeconds(metres: number): number {
  return Math.ceil(metres / WALK_M_PER_S);
}

export interface StopGrid {
  near(point: Point): StopWalk[];
}

/** Buckets stops into cells one access walk wide, so a lookup only visits nine cells. */
export function buildStopGrid(lat: Float64Array, lon: Float64Array): StopGrid {
  const cellLat = (MAX_ACCESS_WALK_S * WALK_M_PER_S) / 111_000;
  const maxLat = lat.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  const cellLon = cellLat / Math.cos(Math.min(maxLat + 1, 89) * RADIANS);
  const cells = new Map<string, number[]>();
  for (let stop = 0; stop < lat.length; stop++) {
    const key = `${Math.floor(lat[stop] / cellLat)},${Math.floor(lon[stop] / cellLon)}`;
    const cell = cells.get(key);
    if (cell) cell.push(stop);
    else cells.set(key, [stop]);
  }

  return {
    near(point) {
      const row = Math.floor(point.lat / cellLat);
      const column = Math.floor(point.lon / cellLon);
      const found: StopWalk[] = [];
      for (let r = row - 1; r <= row + 1; r++) {
        for (let c = column - 1; c <= column + 1; c++) {
          for (const stop of cells.get(`${r},${c}`) ?? []) {
            const seconds = walkSeconds(distanceM(point, { lat: lat[stop], lon: lon[stop] }));
            if (seconds <= MAX_ACCESS_WALK_S) found.push({ stop, seconds });
          }
        }
      }
      return found.sort((a, b) => a.seconds - b.seconds || a.stop - b.stop);
    },
  };
}
