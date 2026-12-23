import { describe, expect, it } from 'vitest';
import { firstDeparture, scan } from '../src/engine/scan.ts';
import { connectionsOf, footpathsOf, type Hop, type Walk } from './toy.ts';

const LIMIT = 5400;

function run(hops: Hop[], walks: Walk[] = [], options: { depart?: number; limit?: number } = {}) {
  const trips = Math.max(0, ...hops.map((hop) => hop[4])) + 1;
  const earliest = scan(
    connectionsOf(hops),
    footpathsOf(6, walks),
    trips,
    [{ stop: 0, seconds: 0 }],
    options.depart ?? 0,
    options.limit ?? LIMIT,
    { board: 60, alight: 0 },
  );
  return Array.from(earliest);
}

describe('scan', () => {
  it('rides a direct bus and leaves other stops unreached', () => {
    expect(run([[60, 600, 0, 1, 0]])).toEqual([0, 600, Infinity, Infinity, Infinity, Infinity]);
  });

  it('needs a minute at the stop before the first boarding', () => {
    expect(run([[59, 600, 0, 1, 0]])[1]).toBe(Infinity);
  });

  it('allows a change with exactly the buffer and refuses one second less', () => {
    const first: Hop = [60, 600, 0, 1, 0];
    expect(run([first, [660, 900, 1, 2, 1]])[2]).toBe(900);
    expect(run([first, [659, 900, 1, 2, 1]])[2]).toBe(Infinity);
  });

  it('needs no buffer to stay on the same bus', () => {
    expect(run([[60, 600, 0, 1, 0], [600, 900, 1, 2, 0]])[2]).toBe(900);
  });

  it('changes stops on foot but never chains walks', () => {
    const hops: Hop[] = [[60, 600, 0, 1, 0], [760, 1000, 2, 4, 1]];
    const reached = run(hops, [[1, 2, 100], [2, 3, 100]]);
    expect(reached[2]).toBe(700);
    expect(reached[4]).toBe(1000);
    expect(reached[3]).toBe(Infinity);
  });

  it('walks on from a later bus even where an earlier walk already arrived', () => {
    // Stop 2 is reached on foot at 700 and by bus at 800. Only the bus rider may walk to 3.
    const hops: Hop[] = [[60, 600, 0, 1, 0], [70, 800, 0, 2, 1]];
    const reached = run(hops, [[1, 2, 100], [2, 3, 50]]);
    expect(reached[2]).toBe(700);
    expect(reached[3]).toBe(850);
  });

  it('includes an arrival exactly on the limit and nothing after it', () => {
    expect(run([[60, 600, 0, 1, 0]], [], { limit: 600 })[1]).toBe(600);
    expect(run([[60, 601, 0, 1, 0]], [], { limit: 600 })[1]).toBe(Infinity);
    expect(run([[60, 600, 0, 1, 0]], [[1, 2, 1]], { limit: 600 })[2]).toBe(Infinity);
  });

  it('runs through midnight without wrapping', () => {
    const hops: Hop[] = [[86_000, 86_700, 0, 1, 0], [86_760, 90_600, 1, 2, 1]];
    expect(run(hops, [], { depart: 85_900 })[2]).toBe(90_600);
  });

  it('handles a loop that calls at a stop twice', () => {
    const loop: Hop[] = [[60, 300, 0, 1, 0], [300, 600, 1, 0, 0], [600, 900, 0, 2, 0]];
    expect(run(loop).slice(0, 3)).toEqual([0, 300, 900]);
    // Too late for the first call at stop 0, in time for the second.
    expect(run(loop, [], { depart: 100 }).slice(0, 3)).toEqual([100, Infinity, 900]);
  });

  it('prefers the faster of two services', () => {
    expect(run([[60, 900, 0, 1, 0], [120, 600, 0, 1, 1]])[1]).toBe(600);
  });

  it('gives the same answer when asked twice', () => {
    const hops: Hop[] = [[60, 600, 0, 1, 0], [660, 900, 1, 2, 1]];
    expect(run(hops)).toEqual(run(hops));
  });
});

describe('firstDeparture', () => {
  it('finds the first of equal departures and the end of the list', () => {
    const dep = Uint32Array.from([10, 20, 20, 30]);
    expect([5, 20, 21, 31].map((time) => firstDeparture(dep, time))).toEqual([0, 1, 3, 4]);
  });
});
