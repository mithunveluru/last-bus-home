import type { Connections, Footpaths, StopWalk } from './types.ts';

export const TRANSFER_BUFFER_S = 60;

export interface Buffers {
  /** Time needed at a stop before boarding. */
  board: number;
  /** Time needed after alighting before anything else can happen. */
  alight: number;
}

/** Index of the first connection departing at or after `time`. */
export function firstDeparture(dep: Uint32Array, time: number): number {
  let low = 0;
  let high = dep.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (dep[middle] < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * Connection scan. Returns the earliest arrival at every stop, or Infinity when the stop
 * cannot be reached by `depart + maxTravel`.
 */
export function scan(
  connections: Connections,
  footpaths: Footpaths,
  tripCount: number,
  starts: StopWalk[],
  depart: number,
  maxTravel: number,
  buffers: Buffers,
): Float64Array {
  const { dep, arr, from, to, trip } = connections;
  const { offsets, targets, seconds } = footpaths;
  const deadline = depart + maxTravel;
  const stopCount = offsets.length - 1;
  const earliest = new Float64Array(stopCount).fill(Infinity);
  // Walks do not chain, so a bus arrival matters even at a stop already reached sooner on foot.
  const earliestByBus = new Float64Array(stopCount).fill(Infinity);
  const boarded = new Uint8Array(tripCount);

  let firstStart = Infinity;
  for (const start of starts) {
    const time = depart + start.seconds;
    if (time <= deadline && time < earliest[start.stop]) earliest[start.stop] = time;
    firstStart = Math.min(firstStart, time);
  }
  if (firstStart === Infinity) return earliest;

  for (let i = firstDeparture(dep, firstStart + buffers.board); i < dep.length; i++) {
    if (dep[i] > deadline) break;
    if (!boarded[trip[i]]) {
      if (earliest[from[i]] + buffers.board > dep[i]) continue;
      boarded[trip[i]] = 1;
    }
    const stop = to[i];
    const time = arr[i] + buffers.alight;
    if (time > deadline || time >= earliestByBus[stop]) continue;
    earliestByBus[stop] = time;
    if (time < earliest[stop]) earliest[stop] = time;
    for (let edge = offsets[stop]; edge < offsets[stop + 1]; edge++) {
      const walked = time + seconds[edge];
      if (walked <= deadline && walked < earliest[targets[edge]]) earliest[targets[edge]] = walked;
    }
  }
  return earliest;
}
