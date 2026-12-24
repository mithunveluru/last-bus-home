import type { LastBus } from '../engine/lastBuses.ts';
import type { Network } from '../engine/network.ts';
import type { Bounds } from '../engine/raster.ts';
import type { Rescue, Ride } from '../engine/rides.ts';
import type { StepStats } from '../engine/sweep.ts';
import type { Mode, Point } from '../engine/types.ts';

/** Everything that decides the answer except the slider position. */
export interface Trip {
  lat: number;
  lon: number;
  mode: Mode;
  maxTravel: number;
}

export type Request =
  | { type: 'trip'; id: number; trip: Trip; step: number }
  | { type: 'step'; id: number; step: number }
  | { type: 'rides'; id: number; from: Point; home: Point; maxTravel: number }
  | { type: 'rescue'; id: number; from: Point; home: Point; now: number };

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

export interface RideHome extends Ride {
  /** For each change, the soonest way home if that bus is missed. The first leg has none. */
  ifMissed: (Ride | undefined)[];
}

export interface RidesHome {
  type: 'rides';
  id: number;
  /** Every ride of the night, first to go first. */
  rides: RideHome[];
  /** The last departure in the timetable. */
  end: number;
}

export interface RescueFound {
  type: 'rescue';
  id: number;
  rescue: Rescue | undefined;
}

export interface Failure {
  type: 'failure';
  message: string;
}

export type Response = Ready | Nearby | Frame | Sweep | RidesHome | RescueFound | Failure;
