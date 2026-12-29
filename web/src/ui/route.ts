import type { Leg } from '../engine/rides.ts';
import type { Point } from '../engine/types.ts';
import type { RideHome } from '../worker/messages.ts';
import type { Context } from './context.ts';
import { clock } from './format.ts';
import type { SavedPlace } from './saved.ts';

export type Spot = [lon: number, lat: number];

/** A way home as the map draws it. */
export interface RouteShape {
  lines: { kind: 'first' | 'later' | 'walk'; path: Spot[] }[];
  marks: { kind: 'stop' | 'home'; at: Spot; label: string; /** Which side of the mark a dotted line leaves from. */ line?: 'east' | 'west' }[];
}

/** A shorter walk would not show. */
const WALK_S = 60;
/** With the map beside the panel there is room for times as well. */
const ROOMY = matchMedia('(min-width: 860px)');

const spot = ({ lat, lon }: Point): Spot => [lon, lat];
const timed = (name: string, time: number) => (ROOMY.matches ? `${name}, ${clock(time)}` : name);

export function placeShape(place: SavedPlace, kind: 'stop' | 'home' = 'home'): RouteShape {
  return { lines: [], marks: [{ kind, at: spot(place), label: place.name }] };
}

export function rideShape(
  { stopAt, stopName }: Context,
  { legs, lastWalkSeconds, home: homeBy }: Pick<RideHome, 'legs' | 'lastWalkSeconds'> & { home: number },
  start: SavedPlace,
  home: SavedPlace,
  /** Reached by auto instead of on foot, so every bus comes later. */
  byAuto = false,
): RouteShape {
  const at = (stop: number) => spot(stopAt(stop));
  const [first] = legs;
  const last = legs[legs.length - 1];
  const walks = byAuto || first.walkSeconds >= WALK_S;
  const shape: RouteShape = {
    lines: legs.map((leg: Leg, i) => ({ kind: i === 0 && !byAuto ? 'first' : 'later', path: leg.path.map(at) })),
    marks: [{ kind: 'stop', at: at(first.from), label: timed(walks ? stopName(first.from) : start.name, first.dep) }],
  };
  if (walks) {
    // Side by side, a name would cover the line to the other one.
    const { lat, lon } = stopAt(first.from);
    const beside = Math.abs(start.lon - lon) > Math.abs(start.lat - lat);
    if (beside) shape.marks[0].line = start.lon > lon ? 'east' : 'west';
    shape.lines.push({ kind: 'walk', path: [spot(start), at(first.from)] });
    shape.marks.push({ kind: 'stop', at: spot(start), label: start.name, line: beside && start.lon < lon ? 'east' : 'west' });
  }
  legs.slice(1).forEach((leg, i) => {
    if (leg.from !== legs[i].to) shape.lines.push({ kind: 'walk', path: [at(legs[i].to), at(leg.from)] });
    shape.marks.push({ kind: 'stop', at: at(leg.from), label: timed(ROOMY.matches ? `Change at ${stopName(leg.from)}` : stopName(leg.from), leg.dep) });
  });
  if (lastWalkSeconds >= WALK_S) shape.lines.push({ kind: 'walk', path: [at(last.to), spot(home)] });
  shape.marks.push({ kind: 'home', at: lastWalkSeconds >= WALK_S ? spot(home) : at(last.to), label: timed(home.name, homeBy) });
  return shape;
}
