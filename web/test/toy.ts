import type { Connections, Footpaths } from '../src/engine/types.ts';

export type Hop = [dep: number, arr: number, from: number, to: number, trip: number];
export type Walk = [from: number, to: number, seconds: number];

export function connectionsOf(hops: Hop[]): Connections {
  const sorted = [...hops].sort((a, b) => a[0] - b[0]);
  const column = (i: number) => Uint32Array.from(sorted, (hop) => hop[i]);
  return { dep: column(0), arr: column(1), from: column(2), to: column(3), trip: column(4) };
}

/** Walks are given once and work both ways. */
export function footpathsOf(stopCount: number, walks: Walk[]): Footpaths {
  const both = walks.flatMap(([a, b, s]): Walk[] => [[a, b, s], [b, a, s]]);
  both.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const offsets = new Uint32Array(stopCount + 1);
  for (const [from] of both) offsets[from + 1]++;
  for (let i = 0; i < stopCount; i++) offsets[i + 1] += offsets[i];
  return {
    offsets,
    targets: Uint32Array.from(both, (walk) => walk[1]),
    seconds: Uint16Array.from(both, (walk) => walk[2]),
  };
}
