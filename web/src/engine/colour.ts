import type { Picture } from './raster.ts';

type Rgb = readonly [number, number, number];

/** One teal hue, from deep (soon) to pale (just within the limit). Lightness only rises. */
export const RAMP: readonly Rgb[] = [
  [6, 88, 98],
  [24, 134, 141],
  [92, 182, 182],
  [164, 217, 212],
];
const REACHED_ALPHA = 225;
/** Faint lacquer red for places reachable at 8 pm but not now. */
const LOST: Rgb = [156, 34, 66];
const LOST_ALPHA = 34;

export function rampColour(share: number): Rgb {
  const position = Math.min(Math.max(share, 0), 1) * (RAMP.length - 1);
  const low = Math.min(Math.floor(position), RAMP.length - 2);
  const mix = position - low;
  const channel = (i: 0 | 1 | 2) =>
    Math.round(RAMP[low][i] + (RAMP[low + 1][i] - RAMP[low][i]) * mix);
  return [channel(0), channel(1), channel(2)];
}

/** RGBA image of the reachable area, with ground lost since the baseline shown faintly. */
export function colourPicture(
  now: Picture,
  baseline: Picture,
  maxTravel: number,
): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(now.seconds.length * 4);
  const shades = Array.from({ length: 256 }, (_, i) => rampColour(i / 255));
  for (let i = 0; i < now.seconds.length; i++) {
    const reached = (now.coverage[i] / 255) * REACHED_ALPHA;
    const lost = (baseline.coverage[i] / 255) * LOST_ALPHA;
    if (reached >= lost && reached > 0) {
      const shade = shades[Math.min(255, Math.floor((now.seconds[i] / maxTravel) * 256))];
      pixels.set(shade, i * 4);
      pixels[i * 4 + 3] = reached;
    } else if (lost > 0) {
      pixels.set(LOST, i * 4);
      pixels[i * 4 + 3] = lost;
    }
  }
  return pixels;
}
