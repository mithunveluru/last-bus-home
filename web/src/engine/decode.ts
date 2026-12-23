import type { Connections, Footpaths, Stops, Timetable, Trips } from './types.ts';

export class DataError extends Error {}

const LAST_VALID_TIME_S = 48 * 3600;

function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new DataError(message);
}

/** Splits a little-endian uint32 payload into equal arrays after a count header. */
function columns(bytes: ArrayBuffer, count: number, header: number, name: string): Uint32Array[] {
  check(bytes.byteLength >= header * 4, `${name} is truncated`);
  const rows = new DataView(bytes).getUint32(0, true);
  check(bytes.byteLength === (header + rows * count) * 4, `${name} has the wrong length`);
  return Array.from(
    { length: count },
    (_, i) => new Uint32Array(bytes, (header + i * rows) * 4, rows),
  );
}

function allBelow(values: Uint32Array, limit: number): boolean {
  return values.every((value) => value < limit);
}

export function decodeConnections(bytes: ArrayBuffer): Connections {
  const [dep, arr, from, to, trip] = columns(bytes, 5, 1, 'connections');
  for (let i = 0; i < dep.length; i++) {
    check(arr[i] > dep[i] && arr[i] <= LAST_VALID_TIME_S, 'connection has an impossible time');
    check(i === 0 || dep[i] >= dep[i - 1], 'connections are not sorted');
  }
  return { dep, arr, from, to, trip };
}

export function decodeFootpaths(bytes: ArrayBuffer): Footpaths {
  check(bytes.byteLength >= 8, 'footpaths is truncated');
  const view = new DataView(bytes);
  const stopCount = view.getUint32(0, true);
  const edgeCount = view.getUint32(4, true);
  const targetsAt = 8 + (stopCount + 1) * 4;
  const secondsAt = targetsAt + edgeCount * 4;
  check(bytes.byteLength === secondsAt + edgeCount * 2, 'footpaths has the wrong length');
  const offsets = new Uint32Array(bytes, 8, stopCount + 1);
  const targets = new Uint32Array(bytes, targetsAt, edgeCount);
  const ordered = offsets.every((offset, i) => i === 0 || offset >= offsets[i - 1]);
  check(offsets[0] === 0 && ordered && offsets[stopCount] === edgeCount, 'footpaths are corrupt');
  check(allBelow(targets, stopCount), 'footpath leads to an unknown stop');
  return { offsets, targets, seconds: new Uint16Array(bytes, secondsAt, edgeCount) };
}

function isStrings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isNumbersWithin(value: unknown, limit: number): value is number[] {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === 'number' && Math.abs(item) <= limit)
  );
}

export function decodeStops(value: unknown): Stops {
  check(typeof value === 'object' && value !== null, 'stops is not an object');
  const { id, name, lat, lon } = value as Record<string, unknown>;
  check(isStrings(id) && isStrings(name), 'stop names are not text');
  check(isNumbersWithin(lat, 90) && isNumbersWithin(lon, 180), 'stop has an invalid position');
  const sameLength = [name, lat, lon].every((column) => column.length === id.length);
  check(sameLength && id.length > 0, 'stops has uneven columns');
  return { id, name, lat: Float64Array.from(lat), lon: Float64Array.from(lon) };
}

export interface RawTimetable {
  stops: unknown;
  names: unknown;
  trips: ArrayBuffer;
  connections: ArrayBuffer;
  footpaths: ArrayBuffer;
}

export function decodeTimetable(raw: RawTimetable): Timetable {
  const stops = decodeStops(raw.stops);
  check(typeof raw.names === 'object' && raw.names !== null, 'names is not an object');
  const { route: routes, place: places } = raw.names as Record<string, unknown>;
  check(isStrings(routes) && isStrings(places), 'route or place names are not text');
  const [route, origin, destination] = columns(raw.trips, 3, 1, 'trips');
  const trips: Trips = { route, origin, destination };
  const connections = decodeConnections(raw.connections);
  const footpaths = decodeFootpaths(raw.footpaths);

  const stopCount = stops.id.length;
  check(footpaths.offsets.length === stopCount + 1, 'footpaths and stops disagree');
  check(allBelow(route, routes.length), 'trip has an unknown route');
  check(allBelow(connections.trip, route.length), 'connection has an unknown trip');
  for (const column of [origin, destination]) {
    check(allBelow(column, places.length), 'trip has an unknown end');
  }
  for (const column of [connections.from, connections.to]) {
    check(allBelow(column, stopCount), 'connection has an unknown stop');
  }
  return { stops, routes, places, trips, connections, footpaths };
}
