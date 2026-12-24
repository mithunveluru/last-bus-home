import type { Picture } from './raster.ts';

type Rgb = readonly [number, number, number];

/**
 * One pale green, from deeper (soon) to pale (just within the limit). Lightness only rises.
 * It must never be close to the blue of the sea.
 */
export const RAMP: readonly Rgb[] = [
  [188, 219, 209],
  [201, 226, 218],
  [213, 233, 227],
  [224, 239, 235],
];
const REACHED_ALPHA = 225;

export function rampColour(share: number): Rgb {
  const position = Math.min(Math.max(share, 0), 1) * (RAMP.length - 1);
  const low = Math.min(Math.floor(position), RAMP.length - 2);
  const mix = position - low;
  const channel = (i: 0 | 1 | 2) =>
    Math.round(RAMP[low][i] + (RAMP[low + 1][i] - RAMP[low][i]) * mix);
  return [channel(0), channel(1), channel(2)];
}

/** RGBA image of the area in reach. */
export function colourPicture(now: Picture, maxTravel: number): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(now.seconds.length * 4);
  const shades = Array.from({ length: 256 }, (_, i) => rampColour(i / 255));
  for (let i = 0; i < now.seconds.length; i++) {
    if (now.coverage[i] === 0) continue;
    pixels.set(shades[Math.min(255, Math.floor((now.seconds[i] / maxTravel) * 256))], i * 4);
    pixels[i * 4 + 3] = (now.coverage[i] / 255) * REACHED_ALPHA;
  }
  return pixels;
}
