import type { RideHome } from '../worker/messages.ts';
import { departureAt, STEP_COUNT } from '../engine/sweep.ts';
import { distanceM } from '../engine/walk.ts';
import { tonight } from './choose.ts';
import type { Context } from './context.ts';
import { button, byId, group, icon, redraw, text } from './dom.ts';
import { clock } from './format.ts';
import { bigTime, FAILED, heading, sourceLine } from './parts.ts';
import { meetLink } from './link.ts';
import type { Place } from './places.ts';
import { noticeFor } from './remind.ts';
import { placeShape, rideShape } from './route.ts';
import type { SavedPlace } from './saved.ts';
import { createSearch } from './search.ts';
import { hasWalk, missedNotes, rideSteps, setOff, stepList } from './steps.ts';
import { changes, endOf, hourOf, placeName } from './words.ts';

const NOTICE_MIN = 10;
const LAST_STEP = STEP_COUNT - 1;

const list = byId('stay-list');
const lead = byId('stay-lead');
const search = byId('stay-search');
const placeInput = byId<HTMLInputElement>('stay-place');
const message = byId('stay-message');
const placeTitle = byId('spot-title');
const placeBody = byId('spot-body');

/** Street colours by slider step, as in style.ts. */
const colourOf = (step: number) =>
  step >= LAST_STEP ? 'past-12' : step >= 37 ? 'after-11' : step >= 25 ? 'until-11' : step >= 12 ? 'until-10' : 'until-9';

interface Options {
  /** The sweep of the evening with home as its end, if it is in: one byte per stop for each step. */
  sweep: () => { reached: Uint8Array; stops: number } | undefined;
}

/** The plan view: how late someone can stay out, by place. */
export function createPlan(context: Context, { sweep }: Options) {
  const { finder, router, now, stopName } = context;
  const added: Place[] = [];
  let open = false;
  let screen = 'stay';
  let spot: Place | undefined;
  let failed = false;

  function lastStep(place: Place): number {
    const known = sweep();
    if (!known) return -1;
    for (let step = LAST_STEP; step >= 0; step--) {
      if (place.stops.some((stop) => known.reached[step * known.stops + stop])) return step;
    }
    return -1;
  }

  const familiar = (home: SavedPlace): Place[] => {
    const names = new Set(added.map((place) => place.name));
    return [...added, ...(context.gazetteer()?.familiar(home) ?? []).filter((place) => !names.has(place.name))];
  };

  function visit(place: Place) {
    spot = place;
    router.go('plan', 'spot');
  }

  function row(place: Place, step: number): HTMLElement {
    const until = step === LAST_STEP ? 'Past midnight' : clock(departureAt(step));
    const bar = group('span', `stay-bar ${colourOf(step)}`, text('i', '', ''));
    bar.setAttribute('aria-hidden', 'true');
    (bar.firstElementChild as HTMLElement).style.width = `${Math.max(1, (step / LAST_STEP) * 100).toFixed(1)}%`;
    return group('li', step < 0 ? 'none' : '', button(
      'stay', `stay-${place.name}`, () => visit(place),
      text('span', 'stay-name', place.name),
      text('span', 'stay-until', step < 0 ? 'No bus home this evening' : until),
      ...(step < 0 ? [] : [bar]),
    ));
  }

  function showList() {
    const home = context.home();
    context.show('stay');
    search.hidden = !home;
    const pick = () => context.chooseHome(() => router.swap());
    redraw(lead, home?.name ?? '', () => home
      ? ['The latest you can leave each place and still get home to ', button('quiet', 'home', pick, home.name), ' by bus.']
      : ['First say where home is. Then you can see the latest you can leave each place. ', button('second', 'home', pick, 'Choose home')]);
    if (!home) {
      list.replaceChildren();
      message.textContent = failed ? FAILED : '';
      context.draw();
      return;
    }
    context.draw(placeShape({ ...home, name: 'Home' }));
    const ready = sweep() && context.gazetteer();
    message.textContent = failed ? FAILED : ready ? '' : 'Finding your buses';
    if (!ready) return;
    const places = familiar(home)
      .map((place) => ({ place, step: lastStep(place) }))
      .sort((a, b) => b.step - a.step);
    redraw(list, [home.lat, home.lon, ...places.map(({ place, step }) => `${place.name}${step}`)].join(), () =>
      places.map(({ place, step }) => row(place, step)));
  }

  /** The nearest listed place that can be left later than this one. */
  function later(from: Place, home: SavedPlace): HTMLElement[] {
    const here = lastStep(from);
    if (here === LAST_STEP || !sweep()) return [];
    const [best] = familiar(home)
      .filter((place) => lastStep(place) > here)
      .sort((a, b) => distanceM(from, a) - distanceM(from, b));
    if (!best) return [];
    const step = lastStep(best);
    return [group('div', 'ruled', text('h2', '', 'Want to stay later?'),
      group('p', 'lead', 'From ', button('quiet', 'later', () => visit(best), best.name),
        step === LAST_STEP ? ' there are buses home past midnight.' : ` you can leave as late as ${clock(departureAt(step))}.`))];
  }

  /** The list counts night buses too, so the two screens would seem to disagree without this. */
  function nightNote([first, ...rest]: RideHome[]): HTMLElement[] {
    if (!first) return [];
    const how = first.legs.length === 1 ? 'direct' : `with ${changes(first).toLowerCase()}`;
    return [text('p', 'lead', `After a long gap there ${rest.length === 0 ? 'is a night bus' : 'are night buses, the first'} at ` +
      `${clock(first.legs[0].dep)}, ${how}. It gets you home by ${clock(first.home)}.`)];
  }

  function invite(place: Place) {
    context.share({
      words: `I'm going to ${place.name} tonight. Check when your own last bus home leaves:`,
      link: { label: 'Add a link to the place', more: 'It does not show your home', hash: meetLink(place) },
    });
  }

  function showSpot() {
    const home = context.home();
    if (!home || !spot) return router.swap();
    const place = spot;
    context.show('spot');
    placeTitle.textContent = place.name;
    const friends = button('second', 'friends', () => invite(place), icon('share'), 'Ask friends to join');
    const night = context.gazetteer() ? finder.night(place, home) : undefined;
    const drawing = (state: string, build: () => HTMLElement[]) =>
      redraw(placeBody, [place.name, place.lat, home.lat, home.lon, state].join('|'), build);
    if (!night) {
      drawing('wait', () => [text('p', 'message', failed ? FAILED : 'Finding your buses')]);
      return;
    }
    const at = now();
    const { last, lastDirect, runsPast, later: nightBuses } = tonight(night, at);
    const ride = last ?? runsPast;
    if (!ride) {
      drawing('none', () => [
        text('h2', 'title', `No bus gets you home from ${place.name} tonight`), ...later(place, home), sourceLine(context),
        group('div', 'actions', friends),
      ]);
      context.draw(placeShape(place, 'stop'));
      return;
    }
    const past = ride.leave < at;
    const notice = noticeFor(ride, NOTICE_MIN);
    drawing([ride.leave, past, lastStep(place), nightBuses.length].join(), () => [
      ...(last
        ? [
            bigTime(past ? 'The last bus home was at' : 'Last bus home', last.legs[0].dep, 'h2'),
            text('p', 'sentence', `${hasWalk(ride) ? `Leave by ${clock(setOff(ride))}. ` : ''}Home in ${placeName(home.name)} by ${clock(ride.home)}, ` +
              `${ride.legs.length === 1 ? 'direct' : `with ${changes(ride).toLowerCase()}`}.`),
          ]
        : [
            heading(`Buses run past ${hourOf(ride.legs[0].dep)}`, 'title', 'h2'),
            text('p', 'sentence', `The timetable ends at ${endOf(night.end)}, so later ones aren't listed. This is the latest one it has.`),
          ]),
      stepList(rideSteps(ride, stopName, home.name)),
      ...missedNotes(ride),
      ...nightNote(nightBuses),
      ...later(place, home),
      sourceLine(context),
      group('div', 'actions',
        ...(past ? [] : [button('main', 'remind', () => context.remind({
          rides: [
            { label: last ? 'For the last bus' : 'For this bus', ride },
            ...(lastDirect && lastDirect !== ride && lastDirect.leave >= now() ? [{ label: 'For the last direct bus', ride: lastDirect }] : []),
          ],
          from: place.name, to: home.name, tomorrow: false,
        }), icon('bell'), `Remind me at ${clock(ride.legs[0].dep - notice * 60)}`)]),
        friends),
    ]);
    context.draw(rideShape(context, ride, place, home));
  }

  function render() {
    if (!open) return;
    if (screen === 'spot') showSpot();
    else showList();
  }

  createSearch({
    input: placeInput,
    list: byId('stay-place-list'),
    find: (query) => context.gazetteer()?.search(query),
    from: () => context.home(),
    resting: () => '',
    choose(place) {
      if (!added.some((known) => known.name === place.name)) added.unshift(place);
      visit(place);
    },
  });
  byId('spot-share').addEventListener('click', () => spot && invite(spot));

  return {
    show(wanted?: string) {
      open = true;
      screen = wanted === 'spot' && spot ? 'spot' : 'stay';
      render();
    },
    leave() {
      open = false;
    },
    fail() {
      failed = true;
      placeInput.disabled = true;
      render();
    },
    refresh: render,
  };
}
