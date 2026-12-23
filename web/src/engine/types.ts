/** Hops of trips, sorted by departure. Times are seconds of the service day and may pass 86400. */
export interface Connections {
  dep: Uint32Array;
  arr: Uint32Array;
  from: Uint32Array;
  to: Uint32Array;
  trip: Uint32Array;
}

/** Walks between nearby stops, stored as a compressed adjacency list. */
export interface Footpaths {
  offsets: Uint32Array;
  targets: Uint32Array;
  seconds: Uint16Array;
}

/** Per trip: indexes into the route and place names. */
export interface Trips {
  route: Uint32Array;
  origin: Uint32Array;
  destination: Uint32Array;
}

export interface Stops {
  id: string[];
  name: string[];
  lat: Float64Array;
  lon: Float64Array;
}

export interface Timetable {
  stops: Stops;
  routes: string[];
  /** Names of the first and last stops of trips. */
  places: string[];
  trips: Trips;
  connections: Connections;
  footpaths: Footpaths;
}

/** "leave" starts at the pin. "home" ends at the pin. */
export type Mode = 'leave' | 'home';

export interface Point {
  lat: number;
  lon: number;
}

export interface Query extends Point {
  mode: Mode;
  /** Service time at which the rider sets off. */
  depart: number;
  maxTravel: number;
}

export interface StopWalk {
  stop: number;
  seconds: number;
}
