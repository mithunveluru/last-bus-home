import { UNREACHED } from './raster.ts';

type Rgb = readonly [number, number, number];

/** One amber hue, from bright (soon) to dim (just within the limit). Lightness only falls. */
export const RAMP: readonly Rgb[] = [
  [255, 238, 190],
  [246, 186, 84],
  [205, 122, 32],
  [138, 72, 18],
];
const REACHED_ALPHA = 200;
/** Cool grey for places reachable at 8 pm but not now. */
export const LOST: readonly [number, number, number, number] = [128, 150, 196, 58];

export function rampColour(share: number): Rgb {
  const position = Math.min(Math.max(share, 0), 1) * (RAMP.length - 1);
  const low = Math.min(Math.floor(position), RAMP.length - 2);
  const mix = position - low;
  const channel = (i: 0 | 1 | 2) =>
    Math.round(RAMP[low][i] + (RAMP[low + 1][i] - RAMP[low][i]) * mix);
  return [channel(0), channel(1), channel(2)];
}

/** RGBA image of the reachable area, with ground lost since the baseline shown faintly. */
export function colourCells(
  now: Uint16Array,
  baseline: Uint16Array,
  maxTravel: number,
): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(now.length * 4);
  const shades = Array.from({ length: 256 }, (_, i) => rampColour(i / 255));
  for (let i = 0; i < now.length; i++) {
    if (now[i] !== UNREACHED) {
      const shade = shades[Math.min(255, Math.floor((now[i] / maxTravel) * 256))];
      pixels.set(shade, i * 4);
      pixels[i * 4 + 3] = REACHED_ALPHA;
    } else if (baseline[i] !== UNREACHED) {
      pixels.set(LOST, i * 4);
    }
  }
  return pixels;
}
