import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { decodeTimetable } from '../src/engine/decode.ts';
import type { Timetable } from '../src/engine/types.ts';

/** Reads a built timetable from disk, for tests and measurements in Node. */
export function loadTimetable(directory: string): Timetable {
  const json = (name: string): unknown => JSON.parse(readFileSync(join(directory, name), 'utf8'));
  const binary = (name: string) =>
    Uint8Array.from(gunzipSync(readFileSync(join(directory, `${name}.gz`)))).buffer;
  return decodeTimetable({
    stops: json('stops.json'),
    names: json('names.json'),
    trips: binary('trips.bin'),
    connections: binary('connections.bin'),
    footpaths: binary('footpaths.bin'),
  });
}
