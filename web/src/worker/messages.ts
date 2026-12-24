import type { LastBus } from '../engine/lastBuses.ts';
import type { Network } from '../engine/network.ts';
import type { Bounds } from '../engine/raster.ts';
import type { StepStats } from '../engine/sweep.ts';
import type { Mode } from '../engine/types.ts';

/** Everything that decides the answer except the slider position. */
export interface Trip {
  lat: number;
  lon: number;
  mode: Mode;
  maxTravel: number;
}

export type Request =
  | { type: 'trip'; id: number; trip: Trip; step: number }
  | { type: 'step'; id: number; step: number };

export interface Ready {
  type: 'ready';
  names: string[];
  lat: Float64Array;
  lon: Float64Array;
  bounds: Bounds;
  /** The bus network, for drawing. */
  network: Network;
  width: number;
  height: number;
}

export interface Nearby {
  type: 'nearby';
  id: number;
  /** Stops within the access walk. */
  walkable: number;
  nearestStopM: number;
  lastBuses: LastBus[];
}

export interface Frame {
  type: 'frame';
  id: number;
  step: number;
  stats: StepStats;
  baseline: StepStats;
  pixels: Uint8ClampedArray<ArrayBuffer>;
  travel: Float64Array;
}

export interface Sweep {
  type: 'sweep';
  id: number;
  stats: StepStats[];
  /** 1 where a stop is in reach, all stops of step 0 first, then step 1 and so on. */
  reached: Uint8Array<ArrayBuffer>;
}

export interface Failure {
  type: 'failure';
  message: string;
}

export type Response = Ready | Nearby | Frame | Sweep | Failure;
