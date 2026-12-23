import { describe, expect, it } from 'vitest';
import { DataError, decodeTimetable, type RawTimetable } from '../src/engine/decode.ts';

const u32 = (...values: number[]) => Uint32Array.from(values).buffer;

function footpaths(offsets: number[], targets: number[], seconds: number[]): ArrayBuffer {
  const head = Uint32Array.from([offsets.length - 1, targets.length, ...offsets, ...targets]);
  const bytes = new Uint8Array(head.byteLength + seconds.length * 2);
  bytes.set(new Uint8Array(head.buffer));
  bytes.set(new Uint8Array(Uint16Array.from(seconds).buffer), head.byteLength);
  return bytes.buffer;
}

const good = (): RawTimetable => ({
  stops: { id: ['a', 'b'], name: ['<b>A</b>', 'B'], lat: [13, 13.1], lon: [80.2, 80.3] },
  names: { route: ['1A'], place: ['A', 'B'] },
  trips: u32(1, 0, 0, 1),
  connections: u32(1, 72_000, 72_600, 0, 1, 0),
  footpaths: footpaths([0, 1, 2], [1, 0], [100, 100]),
});

describe('decodeTimetable', () => {
  it('reads a valid timetable and leaves names untouched', () => {
    const timetable = decodeTimetable(good());
    expect(timetable.stops.name[0]).toBe('<b>A</b>');
    expect(Array.from(timetable.connections.arr)).toEqual([72_600]);
    expect(Array.from(timetable.footpaths.seconds)).toEqual([100, 100]);
  });

  const broken: [string, Partial<RawTimetable>][] = [
    ['empty connections file', { connections: new ArrayBuffer(0) }],
    ['truncated connections', { connections: u32(2, 1, 2, 3) }],
    ['arrival before departure', { connections: u32(1, 72_600, 72_000, 0, 1, 0) }],
    ['unsorted departures', { connections: u32(2, 9, 8, 10, 10, 0, 0, 1, 1, 0, 0) }],
    ['unknown stop', { connections: u32(1, 72_000, 72_600, 0, 7, 0) }],
    ['unknown trip', { connections: u32(1, 72_000, 72_600, 0, 1, 3) }],
    ['unknown route', { trips: u32(1, 5, 0, 1) }],
    ['footpath to nowhere', { footpaths: footpaths([0, 1, 2], [1, 9], [100, 100]) }],
    ['corrupt footpath offsets', { footpaths: footpaths([0, 9, 2], [1, 0], [100, 100]) }],
    ['too few footpath rows', { footpaths: footpaths([0, 0], [], []) }],
    ['latitude off the globe', { stops: { id: ['a'], name: ['A'], lat: [999], lon: [80] } }],
    ['text as a coordinate', { stops: { id: ['a'], name: ['A'], lat: ['13'], lon: [80] } }],
    ['uneven stop columns', { stops: { id: ['a'], name: [], lat: [13], lon: [80] } }],
    ['missing stops', { stops: null }],
    ['route names that are not text', { names: { route: [1], place: [] } }],
    ['trip end without a name', { trips: u32(1, 0, 0, 9) }],
  ];
  it.each(broken)('refuses %s', (_, change) => {
    expect(() => decodeTimetable({ ...good(), ...change })).toThrow(DataError);
  });
});
