import { describe, expect, it } from 'vitest';
import { lastSteps, networkOf, NEVER } from '../src/engine/network.ts';
import { STEP_COUNT } from '../src/engine/sweep.ts';
import { connectionsOf, type Hop } from './toy.ts';

/** Stops 0 and 1 face each other across a road. 2 and 3 are further along, and 4 is far away. */
const lat = Float64Array.of(13, 13.0002, 13.01, 13.02, 13.2);
const lon = new Float64Array(5).fill(80.2);
const network = (hops: Hop[]) => networkOf(connectionsOf(hops), lat, lon);

describe('networkOf', () => {
  it('draws stops on both sides of a road as one point between them', () => {
    const { hubOf, hubLat } = network([]);
    expect([...hubOf]).toEqual([0, 0, 1, 2, 3]);
    expect(hubLat[0]).toBeCloseTo(13.0001, 6);
  });

  it('keeps each link once, whichever way buses run', () => {
    const { from, to } = network([
      [100, 200, 0, 2, 0],
      [300, 400, 2, 1, 1],
      [500, 600, 3, 2, 2],
    ]);
    expect([...from]).toEqual([0, 1]);
    expect([...to]).toEqual([1, 2]);
  });

  it('drops hops too long to draw as a street, and hops inside one point', () => {
    expect(network([[100, 200, 3, 4, 0], [300, 400, 0, 1, 0]]).from).toHaveLength(0);
  });
});

describe('lastSteps', () => {
  const lines = network([[100, 200, 0, 2, 0], [300, 400, 2, 3, 0]]);
  /** Each stop is in reach from step 0 until the step given, NEVER for not at all. */
  const sweep = (until: number[]) => {
    const reached = new Uint8Array(STEP_COUNT * until.length);
    until.forEach((last, stop) => {
      for (let step = 0; step <= last; step++) reached[step * until.length + stop] = 1;
    });
    return reached;
  };

  it('is the last step at which both ends are in reach', () => {
    expect([...lastSteps(lines, sweep([48, 48, 30, 12, NEVER]))]).toEqual([30, 12]);
    expect([...lastSteps(lines, sweep([48, 48, 48, NEVER, NEVER]))]).toEqual([48, NEVER]);
  });

  it('needs only one of the stops at a point', () => {
    expect(lastSteps(lines, sweep([NEVER, 20, 30, 12, NEVER]))[0]).toBe(20);
  });

  it('looks past a gap in the evening', () => {
    const reached = sweep([48, 48, 5, NEVER, NEVER]);
    reached[40 * lat.length + 2] = 1;
    expect(lastSteps(lines, reached)[0]).toBe(40);
  });

  it('counts the first step', () => {
    expect(lastSteps(lines, sweep([48, 48, 0, NEVER, NEVER]))[0]).toBe(0);
  });
});
