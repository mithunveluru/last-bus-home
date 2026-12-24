import type { Point } from '../engine/types.ts';
import type { RideHome } from '../worker/messages.ts';
import type { Finder } from './finder.ts';
import type { Gazetteer } from './places.ts';
import type { RouteShape } from './route.ts';
import type { Router } from './router.ts';
import type { SavedPlace } from './saved.ts';

export interface Message {
  words: string;
  /** What the tick box offers to add, and the part of the address that does it. */
  link?: { label: string; more: string; hash: string };
}

export interface Reminder {
  /** Rides to choose from. The first is chosen to begin with. */
  rides: { label: string; ride: RideHome }[];
  from: string;
  to: string;
  tomorrow: boolean;
  /** Told which ride the rider wants to catch. */
  chose?: (ride: RideHome) => void;
}

/** What the views share. */
export interface Context {
  router: Router;
  finder: Finder;
  /** Missing until the timetable is in. */
  gazetteer(): Gazetteer | undefined;
  /** The time in seconds of the service day. */
  now(): number;
  stopName(stop: number): string;
  stopAt(stop: number): Point;
  /** Straight line to the nearest stop with evening buses. */
  nearestStopM(point: Point): number;
  home(): SavedPlace | undefined;
  /** Opens the screens that set home, then calls `then`. */
  chooseHome(then: () => void): void;
  share(message: Message): void;
  remind(reminder: Reminder): void;
  /** Shows a screen, and moves to its heading if it is a new one. */
  show(screen: string, kind?: string): void;
  /** Draws a route on the map, or only the city. */
  draw(shape?: RouteShape): void;
  openAbout(): void;
}
