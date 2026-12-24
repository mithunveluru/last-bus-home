import type { Leg } from '../engine/rides.ts';
import type { RideHome } from '../worker/messages.ts';
import { group, icon, text } from './dom.ts';
import { clock } from './format.ts';
import { bound, buses, duration, lasting, routeNumber, shortClock, stopCount } from './words.ts';

/** Being at a stop this early allows for a bus that is early, or a slow walk. */
export const EARLY_S = 300;
/** Shorter walks than this are across the road. */
const WALK_S = 60;
/** A longer wait than this is hard to miss a bus in. */
const TIGHT_CHANGE_S = 600;

export type StopName = (stop: number) => string;

export interface Step {
  icon: string;
  /** Rides are marked, so that they stand out from walks and waits. */
  ride?: boolean;
  main: string;
  more: string;
  time: number;
  title?: string;
}

export const hasWalk = (ride: RideHome) => ride.legs[0].walkSeconds >= WALK_S;
/** When to set off. Without a walk the rider is already at the stop. */
export const setOff = (ride: RideHome) => ride.leave - EARLY_S;

export function busStep(leg: Leg, getOff?: string): Step {
  return {
    icon: 'bus',
    ride: true,
    main: `${routeNumber(leg.route)} ${bound(leg)}`,
    more: `${getOff ? `Get off at ${getOff}. ` : ''}${stopCount(leg.hops)}, ${lasting(leg.arr - leg.dep)}`,
    time: leg.dep,
    title: leg.route,
  };
}

export function homeStep(homeName: string, lastWalkSeconds: number, time: number): Step {
  const more = lastWalkSeconds >= WALK_S ? `Home, after a walk of ${lasting(lastWalkSeconds)}` : 'Home';
  return { icon: 'home', main: homeName, more, time };
}

/** A ride as things to do, in order. */
export function rideSteps(ride: RideHome, stopName: StopName, homeName: string): Step[] {
  const [first] = ride.legs;
  const steps: Step[] = [
    hasWalk(ride)
      ? {
          icon: 'walk',
          main: `Walk to ${stopName(first.from)}`,
          more: `${lasting(first.walkSeconds)}. Be there by ${shortClock(first.dep - EARLY_S)}`,
          time: setOff(ride),
        }
      : { icon: 'walk', main: `Be at ${stopName(first.from)}`, more: 'Five minutes early, to be safe', time: first.dep - EARLY_S },
  ];
  ride.legs.forEach((leg, i) => {
    const before = ride.legs[i - 1];
    const next = ride.legs[i + 1];
    if (before) {
      const wait = duration(Math.floor((leg.dep - before.arr) / 60));
      steps.push(
        leg.from === before.to
          ? { icon: 'clock', main: `Change at ${stopName(leg.from)}`, more: `${wait} to change buses`, time: before.arr }
          : {
              icon: 'walk',
              main: `Walk to ${stopName(leg.from)}`,
              more: `${lasting(leg.walkSeconds)}. You have ${wait} to change buses`,
              time: before.arr,
            },
      );
    }
    // The step after this one often names the stop already.
    const named = next ? next.from === leg.to : stopName(leg.to) === homeName;
    steps.push(busStep(leg, named ? undefined : stopName(leg.to)));
  });
  return [...steps, homeStep(homeName, ride.lastWalkSeconds, ride.home)];
}

export function stepList(steps: Step[]): HTMLElement {
  return group(
    'ol',
    'steps',
    ...steps.map((step) => {
      const main = text('span', 'step-main', step.main);
      if (step.title) main.title = step.title;
      const item = group(
        'li',
        step.ride ? 'step ride' : 'step',
        group('span', 'step-icon', icon(step.icon)),
        group('span', 'step-text', main, text('span', 'step-more', step.more)),
        text('span', 'step-time', shortClock(step.time)),
      );
      return item;
    }),
  );
}

/** What to do about each change that is easy to miss. */
export function missedNotes(ride: RideHome): HTMLElement[] {
  return ride.legs.flatMap((leg, i) => {
    if (i === 0 || leg.dep - ride.legs[i - 1].arr > TIGHT_CHANGE_S) return [];
    const plan = ride.ifMissed[i];
    const note = text('p', 'note', '');
    if (plan) {
      note.append(
        text('strong', '', `If you miss the ${routeNumber(leg.route)} at ${shortClock(leg.dep)},`),
        ` take the ${buses(plan.legs)} at ${shortClock(plan.legs[0].dep)} instead. ` +
          `It gets you home by ${clock(plan.home)}.`,
      );
    } else {
      note.append(
        text('strong', '', `The ${routeNumber(leg.route)} at ${shortClock(leg.dep)} matters.`),
        ' If you miss it, there is no later bus home.',
      );
    }
    return [note];
  });
}
