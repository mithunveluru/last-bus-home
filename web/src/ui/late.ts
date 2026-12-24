import type { Leg, Rescue } from '../engine/rides.ts';
import { distanceM } from '../engine/walk.ts';
import type { RideHome } from '../worker/messages.ts';
import type { Night, Tonight } from './choose.ts';
import type { Context } from './context.ts';
import { button, byId, group, icon, redraw, text } from './dom.ts';
import { clock } from './format.ts';
import { heading } from './parts.ts';
import { rideLink } from './link.ts';
import { rideShape, type RouteShape } from './route.ts';
import type { SavedPlace } from './saved.ts';
import { busStep, EARLY_S, homeStep, stepList } from './steps.ts';
import { atPlace, changes, clockList, endOf, hourOf, placeName, rideMessage, roadDistance, routeNumber, shortClock, stopCount } from './words.ts';

/** Later buses named one by one before only the last is. */
const NAMED = 4;

interface Trip {
  start: SavedPlace;
  home: SavedPlace;
}

interface Gone {
  state: Tonight;
  night: Night;
  rescue: Rescue | undefined;
  now: number;
  /** The rider said they missed it, whatever the clock says. */
  byHand: boolean;
  openRide: (ride: RideHome) => void;
}

const soonest = ({ rides }: Rescue) => rides.reduce((a, b) => (b.home < a.home ? b : a));

/** What is left once the last bus of the evening has gone. */
export function createLate(context: Context, journey: () => Trip | undefined) {
  const { finder, router, now, stopName, stopAt } = context;
  let plan: { rescue: Rescue; leg: Leg; home: number; before?: Rescue } | undefined;

  const planBody = byId('rescue-body');
  const planTitle = byId('rescue-title');

  const asRide = ({ leg, home }: Rescue['rides'][number]) => ({
    legs: [leg], home, lastWalkSeconds: Math.max(0, home - leg.arr),
  });
  const shape = (trip: Trip, rescue: Rescue): RouteShape =>
    rideShape(context, asRide(soonest(rescue)), trip.start, trip.home, true);

  function tell() {
    const trip = journey();
    if (!trip || !plan) return;
    const { leg, home, rescue } = plan;
    context.share({
      words: rideMessage({ legs: [leg], home, homeName: trip.home.name, stopName, going: true }),
      link: {
        label: 'Add a link to this plan',
        more: 'It shows the two places and the time',
        // From the stop, because the bus does not leave from where the rider is.
        hash: rideLink(stopAt(rescue.stop), trip.home, leg.dep),
      },
    });
  }
  byId('rescue-share').addEventListener('click', tell);

  function rescueCard(rescue: Rescue): HTMLElement {
    const { leg, home } = soonest(rescue);
    const from = stopName(rescue.stop);
    return group('div', 'card',
      group('div', 'card-head', text('h2', '', 'Auto, then a bus'), text('strong', '', `Home ${shortClock(home)}`)),
      text('p', 'lead', `${roadDistance(rescue.metres)} to ${from}, then the ${routeNumber(leg.route)} at ${clock(leg.dep)}. Direct, ${stopCount(leg.hops)}.`),
      button('take', 'take', () => {
        plan = { rescue, leg, home };
        router.go('home', 'rescue');
      }, 'Take this one', icon('next')));
  }

  const autoRow = ({ start, home }: Trip) =>
    group('div', 'ruled', text('h2', '', 'Auto all the way'), text('p', 'lead', `About ${roadDistance(distanceM(start, home))} by road`));

  const busesRunOn = ({ home }: Trip, rescue: Rescue) =>
    text('p', 'lead', `Buses to ${placeName(home.name)} keep running from ${stopName(rescue.stop)}, about ${roadDistance(rescue.metres)} away by road.`);

  function nothingLeft(trip: Trip, { state, night, now: at }: Gone): HTMLElement[] {
    const { start, home } = trip;
    const { last, lastDirect, runsPast } = state;
    const over = at > night.end;
    let tomorrow = '';
    if (runsPast) tomorrow = `Buses run past ${hourOf(runsPast.legs[0].dep)}.`;
    else if (last && lastDirect === last) tomorrow = `The last bus is at ${clock(last.legs[0].dep)}, and it is direct.`;
    else if (last) {
      const change = `with ${changes(last).toLowerCase()}`;
      tomorrow = lastDirect
        ? `The last direct bus is at ${clock(lastDirect.legs[0].dep)}, and the last ${change} is at ${clock(last.legs[0].dep)}.`
        : `The last bus is at ${clock(last.legs[0].dep)}, ${change}.`;
    }
    const options = [
      ...(lastDirect ? [{ label: 'For the last direct bus', ride: lastDirect }] : []),
      ...(last && last !== lastDirect ? [{ label: 'For the last bus of all', ride: last }] : []),
    ];
    return [
      group('div', 'over', text('p', 'big-label', `It is ${clock(at)}`),
        heading(`There are no more buses ${over ? '' : 'home '}in tonight's timetable.`),
        text('p', 'lead', `It ends at ${endOf(night.end)}. Some buses may still run after that, but we can't tell you which.`)),
      group('div', 'ruled', text('h2', '', 'Get home another way'),
        text('p', 'lead', `${placeName(home.name)} is about ${roadDistance(distanceM(start, home))} by road. Choose a well-lit place to wait for your auto or cab.`)),
      group('div', 'ruled', text('h2', '', 'Tomorrow night'), text('p', 'lead', tomorrow)),
      group('div', 'actions',
        ...(options.length > 0
          ? [button('main', 'tomorrow', () => context.remind({ rides: options, from: start.name, to: home.name, tomorrow: true }), icon('bell'), 'Remind me tomorrow')]
          : []),
        button('second', 'where', () => context.share({
          words: `I'm ${atPlace(start.name)}, and the last bus to ${placeName(home.name)} has gone. I'm looking for an auto or a cab.`,
        }), icon('share'), 'Tell someone where I am')),
    ];
  }

  return {
    shape,
    hasPlan: () => plan !== undefined,
    forget: () => (plan = undefined),

    /** The evening had rides, and none is left. */
    gone(trip: Trip, details: Gone): HTMLElement[] {
      const { state, rescue, now: at, byHand, openRide } = details;
      const [wait] = state.later;
      if (!rescue && !wait) return nothingLeft(trip, details);
      const last = state.last?.legs[0].dep;
      let title = 'The last bus has gone.';
      if (rescue) {
        const which = last === undefined ? 'The last bus we know of' : `The ${shortClock(last)}`;
        // The stop may be too far to reach in time while the bus is still on its way there.
        title = last !== undefined && last > at && !byHand
          ? `It's too late for the ${shortClock(last)}, but you can still get home.`
          : `${which} has gone, but you can still get home.`;
      }
      return [
        heading(title),
        ...(rescue ? [busesRunOn(trip, rescue), rescueCard(rescue)] : []),
        ...(wait
          ? [button('ruled wait', 'wait', () => openRide(wait),
              group('span', '', text('strong', '', `Wait ${atPlace(trip.start.name)}`),
                text('small', '', `${routeNumber(wait.legs[0].route)} at ${clock(wait.legs[0].dep)}, ${changes(wait).toLowerCase()}`)),
              text('strong', '', `Home ${shortClock(wait.home)}`))]
          : []),
        autoRow(trip),
      ];
    },

    /** No ride at any time tonight, even within two hours. */
    never(trip: Trip, rescue: Rescue | undefined): HTMLElement[] {
      return [
        heading('No bus gets you home from here tonight'),
        ...(rescue ? [busesRunOn(trip, rescue), rescueCard(rescue)] : [text('p', 'lead', 'Not even within 2 hours, with changes.')]),
        autoRow(trip),
      ];
    },

    showPlan() {
      const trip = journey();
      if (!trip || !plan) return router.swap();
      const at = now();
      if (plan.leg.dep <= at) {
        // Only now, because a rider on the way to the stop should not see their bus change.
        const help = finder.rescue(trip.start, trip.home, at);
        if (help?.rescue) {
          plan = { rescue: help.rescue, ...soonest(help.rescue), before: plan.rescue };
        }
        else if (help) return router.swap();
      }
      const { rescue, leg, home, before } = plan;
      // The new plan starts from where they first were. By now they may be waiting at the stop it named before.
      const waiting = before?.rides.find((ride) => ride.leg.dep > at)?.leg.dep;
      const from = stopName(rescue.stop);
      const later = rescue.rides.map((ride) => ride.leg.dep).filter((dep) => dep > leg.dep);
      const named = later.slice(0, NAMED);
      context.show('rescue');
      planTitle.textContent = `Home by ${clock(home)}`;
      redraw(planBody, [rescue.stop, leg.dep, Math.floor(at / 60)].join(), () => {
        const { lat, lon } = stopAt(rescue.stop);
        const directions = group('a', 'main', icon('map'), `Directions to ${from}`) as HTMLAnchorElement;
        directions.href = `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(5)},${lon.toFixed(5)}`;
        directions.target = '_blank';
        directions.rel = 'noopener noreferrer';
        directions.dataset.key = 'directions';
        return [
          ...(before && waiting !== undefined
            ? [text('p', 'note', `Already at ${stopName(before.stop)}? The next direct bus there is at ${clock(waiting)}.`)]
            : []),
          stepList([
            { icon: 'auto', ride: true, main: `Auto to ${from}`, more: `About ${roadDistance(rescue.metres)}. Be there by ${shortClock(leg.dep - EARLY_S)}`, time: at },
            busStep(leg, stopName(leg.to) === trip.home.name ? undefined : stopName(leg.to)),
            homeStep(trip.home.name, home - leg.arr, home),
          ]),
          group('div', 'ruled', text('h2', '', 'If you miss that one'),
            text('p', 'lead', later.length === 0
              ? `There is no later direct bus from ${from} in this timetable.`
              : `More direct buses leave ${from} at ${clockList(named)}.` +
                (later.length > NAMED ? ` The last in this timetable is ${clock(later[later.length - 1])}.` : ''))),
          text('p', 'fine', 'Scheduled times from April 2026, not live. The time by auto is a guess.'),
          group('div', 'actions', directions,
            button('second', 'tell', tell, icon('share'), "Tell someone I'm on my way")),
        ];
      });
      context.draw(rideShape(context, asRide({ leg, home }), trip.start, trip.home, true));
    },
  };
}
