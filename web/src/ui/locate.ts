import type { Point } from '../engine/types.ts';
import { REGION } from './link.ts';

export const LOCATING = 'Finding where you are.';

/** Asks the browser where the rider is. Nothing is kept, and nothing is asked until this is called. */
export function locate(found: (point: Point) => void, failed: (message: string) => void): void {
  // Older or insecure contexts lack this, whatever the types say.
  if (!('geolocation' in navigator)) {
    failed('This browser cannot share your location. Search for a stop instead.');
    return;
  }
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      const point = { lat: coords.latitude, lon: coords.longitude };
      const { south, north, west, east } = REGION;
      if (point.lat < south || point.lat > north || point.lon < west || point.lon > east) {
        failed('You seem to be outside Chennai. Search for a stop instead.');
        return;
      }
      found(point);
    },
    () => failed('Your location is not available. Search for a stop instead.'),
    { maximumAge: 60_000, timeout: 10_000 },
  );
}

/** Whether the rider said yes on an earlier visit, so that looking now asks them nothing. */
export async function mayLocate(): Promise<boolean> {
  try {
    return (await navigator.permissions.query({ name: 'geolocation' })).state === 'granted';
  } catch {
    return false;
  }
}
