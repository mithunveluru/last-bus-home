import { DataError, decodeTimetable } from '../engine/decode.ts';
import type { Timetable } from '../engine/types.ts';

async function fetchFile(base: string, name: string): Promise<globalThis.Response> {
  const response = await fetch(`${base}${name}`);
  if (!response.ok) throw new DataError(`${name} answered ${response.status}`);
  return response;
}

async function fetchBinary(base: string, name: string): Promise<ArrayBuffer> {
  const bytes = await (await fetchFile(base, `${name}.gz`)).arrayBuffer();
  const head = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  // Some servers label .gz files so that the browser has already unpacked them.
  if (head[0] !== 0x1f || head[1] !== 0x8b) return bytes;
  const unpacked = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(unpacked).arrayBuffer();
}

export async function fetchTimetable(base: string): Promise<Timetable> {
  const json = async (name: string): Promise<unknown> => (await fetchFile(base, name)).json();
  const [stops, names, trips, connections, footpaths] = await Promise.all([
    json('stops.json'),
    json('names.json'),
    fetchBinary(base, 'trips.bin'),
    fetchBinary(base, 'connections.bin'),
    fetchBinary(base, 'footpaths.bin'),
  ]);
  return decodeTimetable({ stops, names, trips, connections, footpaths });
}
