import type { RideHome } from '../worker/messages.ts';
import type { Tonight } from './choose.ts';
import type { Context } from './context.ts';
import { button, byId, group, icon, redraw, text } from './dom.ts';
import { clock } from './format.ts';
import { heading } from './parts.ts';
import { rideShape } from './route.ts';
import type { SavedPlace } from './saved.ts';
import { hasWalk, missedNotes } from './steps.ts';
import { bound, changes, lasting, minutesUntil, routeNumber, shortClock, stopCount } from './words.ts';

/** Minutes worth reading out. Every one of them would be too many. */
const SAID_AT = [10, 5, 1];

const goBody = byId('go-body');
const goSaid = byId('go-said');
const ridingBody = byId('riding-body');

interface Options {
  journey: () => { start: SavedPlace; home: SavedPlace } | undefined;
  missed: (ride: RideHome) => void;
  arrived: () => void;
  shareRide: (ride: RideHome, onWay: boolean) => void;
}

/** "Leave now", and the ride itself. Both follow the timetable, because nothing here is live. */
export function createGoing(context: Context, { journey, missed, arrived, shareRide }: Options) {
  const { router, stopName } = context;
  let riding: { ride: RideHome; leg: number } | undefined;
  let said = 0;

  byId('riding-share').addEventListener('click', () => riding && shareRide(riding.ride, true));

  function nameOf(ride: RideHome, state: Tonight | undefined): string {
    if (ride === state?.lastDirect) return 'the last direct bus';
    return ride === state?.last ? 'the last bus' : 'your bus';
  }

  function afterThis(state: Tonight): string {
    const [next, ...more] = state.left;
    const describe = (ride: RideHome) =>
      `${clock(ride.legs[0].dep)}, ${ride.legs.length === 1 ? 'direct' : `with ${changes(ride).toLowerCase()}`}`;
    if (!next) {
      const [night] = state.later;
      if (night) return `Miss it and the next one is not until ${describe(night)}.`;
      return state.runsPast ? '' : 'Miss it and there is no later bus tonight.';
    }
    const which = `at ${describe(next)}`;
    return more.length === 0 && !state.runsPast
      ? `Miss it and you still have one more, ${which}.`
      : `Miss it and the next one is ${which}.`;
  }

  return {
    riding: () => riding !== undefined,

    /** `after` is what is left of the evening without this ride. */
    showLeave(ride: RideHome, after: Tonight | undefined, now: number) {
      const trip = journey();
      if (!trip) return;
      const [first] = ride.legs;
      const minutes = minutesUntil(first.dep, now);
      const from = stopName(first.from);
      redraw(goBody, [ride.leave, ride.home, minutes, after?.left.length].join(), () => [
        group('div', 'trip', text('p', '', `${trip.start.name} to ${trip.home.name}`), button('quiet', 'close', () => router.back(), 'Close')),
        group('div', 'countdown',
          heading(minutes === 0 ? 'Your bus is due now' : 'Leave now', 'go-title'),
          ...(minutes === 0
            ? [text('p', 'go-more', `It leaves ${from} at ${clock(first.dep)}.`)]
            : [
                group('p', 'big-time', String(minutes), text('small', '', ' min')),
                text('p', 'go-more', `until ${nameOf(ride, after)}, at ${clock(first.dep)} from ${from}.` +
                  (hasWalk(ride) ? ` The stop is a walk of ${lasting(first.walkSeconds)}.` : '')),
              ])),
        group('div', 'go-bus',
          text('strong', 'go-route', routeNumber(first.route)),
          group('p', '', text('strong', '', bound(first)),
            text('span', '', `Get off at ${stopName(first.to)}, ${clock(first.arr)}`))),
        ...(after ? [text('p', '', afterThis(after))] : []),
        group('div', 'actions',
          button('second', 'on', () => {
            riding = { ride, leg: 0 };
            router.swap('riding');
          }, icon('bus'), "I'm on the bus"),
          button('quiet', 'missed', () => missed(ride), 'I missed it')),
      ]);
      context.show('go');
      if (minutes !== said && SAID_AT.includes(minutes)) {
        goSaid.textContent = `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} until your bus`;
      }
      said = minutes;
    },

    showRiding() {
      const trip = journey();
      if (!riding || !trip) return;
      const { ride, leg: at } = riding;
      const leg = ride.legs[at];
      const next = ride.legs[at + 1];
      const before = leg.path.slice(1, -1).slice(-2).map(stopName);
      context.show('riding');
      redraw(ridingBody, [ride.leave, ride.home, at].join(), () => [
        group('div', 'get-off',
          text('p', 'big-label', 'Get off at'),
          text('h2', 'place-title', stopName(leg.to)),
          text('p', 'sentence', `Due at ${clock(leg.arr)}, ${stopCount(leg.hops)} from ${stopName(leg.from)}.`)),
        ...(before.length > 0
          ? [group('div', 'ruled',
              text('h3', '', before.length === 1 ? 'The stop before yours' : 'Two stops before yours'),
              text('p', 'lead', before.join(', then ')))]
          : []),
        ...(next
          ? [group('div', 'ruled',
              text('h3', '', `Then the ${routeNumber(next.route)} at ${clock(next.dep)}`),
              text('p', 'lead', `${bound(next).replace('t', 'T')}, from ${stopName(next.from)}.` +
                (next.from === leg.to ? '' : ` That is a walk of ${lasting(next.walkSeconds)}.`))),
            ...missedNotes({ ...ride, legs: ride.legs.slice(at, at + 2), ifMissed: ride.ifMissed.slice(at, at + 2) })]
          : ride.lastWalkSeconds >= 60
            ? [text('p', 'lead', `Then a walk of ${lasting(ride.lastWalkSeconds)}. Home by ${shortClock(ride.home)}.`)]
            : []),
        text('p', 'fine', 'This follows the timetable, not the bus. If you are running late, watch for the stops above.'),
        group('div', 'actions',
          next
            ? button('main', 'next', () => {
                riding = { ride, leg: at + 1 };
                router.swap('riding');
              }, icon('bus'), `I'm on the ${routeNumber(next.route)}`)
            : button('main', 'home', () => {
                riding = undefined;
                arrived();
              }, icon('home'), "I'm home"),
          ...(next ? [button('quiet', 'stop', () => {
            riding = undefined;
            arrived();
          }, 'Stop following this ride')] : [])),
      ]);
      context.draw(rideShape(context, ride, trip.start, trip.home));
    },
  };
}
