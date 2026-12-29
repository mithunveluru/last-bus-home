import type { Point } from '../engine/types.ts';
import { distanceM, MAX_ACCESS_WALK_S, walkSeconds } from '../engine/walk.ts';
import type { RideHome } from '../worker/messages.ts';
import { type Night, pressing, type Tonight, tonight, type Way, ways } from './choose.ts';
import type { Context } from './context.ts';
import { button, byId, group, icon, redraw, text } from './dom.ts';
import { clock, distance } from './format.ts';
import { createGoing } from './going.ts';
import { createLate } from './late.ts';
import { type Address, rideLink } from './link.ts';
import { LOCATING, locate, mayLocate } from './locate.ts';
import { bigTime, FAILED, heading, sourceLine } from './parts.ts';
import { placeShape, rideShape } from './route.ts';
import type { SavedPlace } from './saved.ts';
import { createSearch } from './search.ts';
import { hasMessage } from './share.ts';
import { hasReminder } from './remind.ts';
import { missedNotes, rideSteps, stepList } from './steps.ts';
import { atPlace, buses, changes, duration, endOf, hourOf, lasting, minutesUntil, placeName, rideMessage, routeNumber, shortClock } from './words.ts';

const HOUR_S = 3600;
/** Before this a countdown to the last bus is of no use to anyone. */
const EVENING_S = 18 * HOUR_S;
/** Time to set off, for a rider who picked a ride. */
const HURRY_S = 600;
/** Rides this close say how many minutes are left. */
const SOON_S = 900;
/** A bus may be a little late, so it only counts as missed after this. */
const GRACE_S = 60;

const welcomeTitle = byId('welcome-title');
const welcomeLead = byId('welcome-lead');
const journeyFields = byId('journey');
const welcomeSlot = byId('journey-welcome');
const answerSlot = byId('journey-answer');
const startInput = byId<HTMLInputElement>('at');
const homeName = byId('home-name');
const journeyMessage = byId('journey-message');
const answerBox = byId('answer-body');
const rideBody = byId('ride-body');
const rideTitle = byId('ride-title');
const inviteTitle = byId('invite-title');
const inviteMessage = byId('invite-message');
const inviteHome = byId('invite-home-name');

const SEARCH_WORDS = 'Search for a stop or area';

/** The get home view: from where someone is to where they live. */
export function createHome(context: Context) {
  const { finder, router, now, stopName } = context;
  /** Where the rider is. Kept in memory only. */
  let start: SavedPlace | undefined;
  /** The two places of a link someone sent. They never replace the reader's own. */
  let link: { start: SavedPlace; home: SavedPlace; at: number } | undefined;
  let invited = false;
  let open = false;
  let screen = 'welcome';
  /** The ride on the ride screen, and the one the rider means to catch. */
  let shown: RideHome | undefined;
  let chosen: RideHome | undefined;
  let closed: RideHome | undefined;
  /** Rides that leave before this were missed, whatever the clock says. */
  let missedUntil = -Infinity;
  let showAll = false;
  let failed = false;

  const journey = () => {
    if (link) return link;
    const home = context.home();
    return start && home ? { start, home } : undefined;
  };
  const time = () => Math.max(now(), missedUntil);

  const late = createLate(context, journey);
  const going = createGoing(context, {
    journey,
    missed,
    arrived() {
      chosen = undefined;
      router.swap();
    },
    shareRide,
  });

  function missed(ride: RideHome) {
    missedUntil = ride.leave + 1;
    chosen = undefined;
    shown = undefined;
    router.swap();
  }

  function shareRide(ride: RideHome, onWay = false) {
    const trip = journey();
    if (!trip) return;
    context.share({
      words: rideMessage({ legs: ride.legs, home: ride.home, homeName: trip.home.name, stopName, going: onWay }),
      link: {
        label: 'Add a link to this plan',
        more: 'It shows the two places and the time',
        hash: rideLink(trip.start, trip.home, ride.legs[0].dep),
      },
    });
  }

  function remindOf(state: Tonight | undefined, first?: RideHome) {
    const trip = journey();
    if (!trip) return;
    const rides: { label: string; ride: RideHome }[] = [];
    const add = (label: string, ride: RideHome | undefined) => {
      if (ride && ride.leave >= time() && !rides.some((known) => known.ride === ride)) rides.push({ label, ride });
    };
    const nameOf = (ride: RideHome) => {
      if (ride === state?.lastDirect) return 'For the last direct bus';
      return ride === state?.last ? 'For the last bus of all' : `For the ${routeNumber(ride.legs[0].route)}`;
    };
    if (first) add(nameOf(first), first);
    add('For the last direct bus', state?.lastDirect);
    add('For the last bus of all', state?.last);
    if (rides.length === 0) add(nameOf(state?.left[0] as RideHome), state?.left[0]);
    if (rides.length === 0) return;
    context.remind({
      rides, from: trip.start.name, to: trip.home.name, tomorrow: false,
      chose: link ? undefined : (ride) => (chosen = ride),
    });
  }

  function openRide(ride: RideHome) {
    shown = ride;
    // Someone else's link is not a ride this reader is about to catch.
    if (!link) chosen = ride;
    closed = undefined;
    router.go('home', 'ride');
  }

  function wayRow({ ride, role }: Way, at: number): HTMLElement {
    const [first] = ride.legs;
    const soon = ride.leave - at <= SOON_S;
    const plain = role === 'last direct' ? 'Last direct' : changes(ride);
    let more = role === 'last direct' ? 'Last direct bus' : plain;
    if (soon) more = `${plain}, in ${minutesUntil(first.dep, at)} min`;
    const route = text('strong', '', buses(ride.legs));
    route.title = ride.legs.map((leg) => leg.route).join(', then ');
    const detail = text('small', soon || role === 'last direct' ? 'hot' : '', more);
    if (ride.legs.length === 2 && !soon) detail.append(text('span', 'wide-only', `, at ${stopName(ride.legs[1].from)}`));
    return group('li', '', button(
      'way', `way-${ride.leave}-${ride.home}`, () => openRide(ride),
      text('span', 'way-time', clock(first.dep)),
      group('span', 'way-bus', route, detail),
      text('span', 'way-home', `Home ${shortClock(ride.home)}`),
      icon('next'),
    ));
  }

  /** Now, the rides listed below and the last one, on a line of whole hours. */
  function nightLine(rows: Way[], last: RideHome | undefined, at: number): HTMLElement {
    const line = group('div', 'night');
    line.setAttribute('aria-hidden', 'true');
    const from = Math.floor(at / HOUR_S) * HOUR_S;
    const to = Math.max(from + 2 * HOUR_S, Math.ceil((rows.at(-1)?.ride.legs[0].dep ?? 0) / HOUR_S) * HOUR_S);
    const place = (time: number) => `${(Math.min(Math.max((time - from) / (to - from), 0.02), 0.98) * 100).toFixed(2)}%`;
    const mark = (className: string, time: number, label = '') => {
      const dot = text('i', className, '');
      dot.style.left = place(time);
      line.append(dot);
      if (!label) return;
      const words = text('span', `${className}-label`, label);
      words.style.left = place(time);
      line.append(words);
    };
    const end = rows.at(-1)?.ride.legs[0].dep ?? at;
    const track = text('i', 'night-track', '');
    track.style.left = place(at);
    track.style.right = `calc(100% - ${place(end)})`;
    line.append(track);
    for (const { ride } of rows) mark(ride === last ? 'night-last' : 'night-ride', ride.legs[0].dep);
    // The two labels would run into each other when the last bus is close.
    if (last && last.legs[0].dep - at > (to - from) * 0.2) mark('night-last', last.legs[0].dep, 'Last bus');
    mark('night-now', at, 'Now');
    return line;
  }

  function sentenceFor(ride: RideHome, at: number): string {
    const left = minutesUntil(ride.legs[0].dep, at);
    const wait = at < EVENING_S ? '' : `${left === 0 ? 'Leaving now' : `${duration(left)} from now`}. `;
    return `${wait}Home by ${clock(ride.home)}.`;
  }

  function evening(night: Night, state: Tonight, at: number): HTMLElement[] {
    const rows = ways(state, at);
    const { last, runsPast, left, later } = state;
    const focus = last ?? left[0];
    const parts: HTMLElement[] = [];
    const hurry = chosen && chosen === closed ? chosen : pressing(state, at, HURRY_S);
    if (hurry && !link && at < hurry.legs[0].dep + GRACE_S) {
      const minutes = minutesUntil(hurry.leave, at);
      parts.push(button('main hurry', 'hurry', () => {
        chosen = hurry;
        closed = undefined;
        router.go('home', 'go');
      }, minutes === 0 ? 'Leave now' : `Leave in ${duration(minutes)}`, icon('next')));
    }
    if (last) {
      parts.push(group(
        'div', 'headline',
        bigTime(at < EVENING_S ? 'Last bus home tonight' : 'Last bus home', last.legs[0].dep),
        bell(() => remindOf(state)),
      ));
      parts.push(text('p', 'sentence', sentenceFor(last, at)));
    } else if (runsPast) {
      parts.push(group('div', 'headline', heading(`Buses run past ${hourOf(runsPast.legs[0].dep)}`), bell(() => remindOf(state))));
      parts.push(text('p', 'sentence', `The timetable ends at ${endOf(night.end)}, so later ones aren't listed.`));
    }
    if (night.maxTravel > 5400) parts.push(text('p', 'lead', 'This takes up to 2 hours.'));
    if (at >= EVENING_S) parts.push(nightLine(rows, last, at));

    const roleOf = (ride: RideHome) => rows.find((row) => row.ride === ride)?.role ?? 'next';
    const list = showAll ? left.map((ride) => ({ ride, role: roleOf(ride) })) : rows;
    const section = group('section', 'ways', text('h2', '', 'Your ways home'), group('ul', 'rows', ...list.map((way) => wayRow(way, at))));
    if (showAll && later.length > 0) {
      section.append(text('h2', 'later', 'Later tonight'), group('ul', 'rows', ...later.map((ride) => wayRow({ ride, role: 'next' }, at))));
    }
    const all = left.length + later.length;
    if (all > rows.length) {
      const more = button('quiet', 'all', () => {
        showAll = !showAll;
        render();
      }, showAll ? 'Show fewer' : `Show all ${all}`);
      more.setAttribute('aria-expanded', String(showAll));
      section.append(more);
    }
    parts.push(section);
    parts.push(group(
      'div', 'wide-only',
      ...missedNotes(focus),
      group(
        'div', 'pair',
        button('main', 'remind', () => remindOf(state), icon('bell'), 'Remind me'),
        button('second', 'share', () => shareRide(focus), icon('share'), 'Share'),
      ),
    ));
    parts.push(button('going phone-only', 'plan', () => router.go('plan'), 'Going somewhere else tonight?', icon('next')));
    return parts;
  }

  function bell(press: () => void): HTMLElement {
    const round = button('round', 'bell', press, icon('bell'));
    round.setAttribute('aria-label', 'Remind me when to leave');
    return round;
  }

  const change = () => {
    link = undefined;
    router.go('home', 'welcome');
  };

  function tripLine({ start: from, home }: { start: SavedPlace; home: SavedPlace }): HTMLElement {
    return group('div', link ? 'trip linked' : 'trip', text('p', '', `${from.name} to ${home.name}`), button('quiet', 'change', change, 'Change'));
  }

  /** What stands in the way of any ride at all, however late it is. */
  function obstacle(from: SavedPlace, home: SavedPlace): HTMLElement[] | undefined {
    const walk = walkSeconds(distanceM(from, home));
    if (walk <= MAX_ACCESS_WALK_S) {
      return [heading("You're a short walk from home"), text('p', 'lead', `About ${lasting(walk)} on foot.`)];
    }
    for (const [place, name] of [[from, placeName(from.name)], [home, `your home, ${placeName(home.name)}`]] as const) {
      const metres = context.nearestStopM(place);
      if (walkSeconds(metres) <= MAX_ACCESS_WALK_S) continue;
      return [
        heading(`There is no bus stop near ${name}`),
        text('p', 'lead', `The nearest stop with evening buses is about ${distance(metres)} away.`),
        place === home && !link
          ? button('second', 'other', () => context.chooseHome(() => router.swap()), 'Change home')
          : button('second', 'other', change, 'Change where you are'),
      ];
    }
    return undefined;
  }

  function answer(trip: { start: SavedPlace; home: SavedPlace }) {
    const at = time();
    const line = tripLine(trip);
    const key = [trip.start.name, trip.home.name, trip.start.lat, trip.start.lon, trip.home.lat, trip.home.lon, Boolean(link)].join();
    const draw = (kind: string, state: string, build: () => HTMLElement[]) => {
      redraw(answerBox, [key, kind, state].join('|'), () => [line, ...build(), sourceLine(context)]);
      context.show('answer', kind);
    };
    if (failed) {
      draw('wait', 'failed', () => [heading('Your way home'), text('p', 'message', FAILED)]);
      return;
    }
    const waiting = () => {
      draw('wait', '', () => [heading('Finding your buses')]);
      context.draw(placeShape(trip.home));
    };
    if (!context.gazetteer()) {
      waiting();
      return;
    }
    const blocked = obstacle(trip.start, trip.home);
    if (blocked) {
      draw('stuck', '', () => blocked);
      context.draw(placeShape(trip.home));
      return;
    }
    const night = finder.night(trip.start, trip.home);
    if (!night) {
      waiting();
      return;
    }
    const minute = Math.ceil(at / 60);
    if (night.rides.length === 0) {
      // By day the buses that could help tonight are hours away.
      const help = at < EVENING_S ? {} : finder.rescue(trip.start, trip.home, at);
      if (!help) {
        waiting();
        return;
      }
      draw('missed', String(minute), () => late.never(trip, help.rescue));
      context.draw(placeShape(trip.home));
      return;
    }
    const state = tonight(night, at);
    if (state.left.length > 0) {
      const focus = state.last ?? state.left[0];
      draw('evening', [minute, showAll, closed === chosen && chosen?.leave].join(), () => evening(night, state, at));
      context.draw(rideShape(context, focus, trip.start, trip.home));
      return;
    }
    const help = finder.rescue(trip.start, trip.home, now());
    if (!help) {
      waiting();
      return;
    }
    const kind = help.rescue || state.later.length > 0 ? 'missed' : 'none';
    const best = help.rescue?.rides.map((ride) => ride.home).join();
    draw(kind, [minute, best, help.rescue?.stop].join(), () =>
      late.gone(trip, { state, night, rescue: help.rescue, now: now(), byHand: missedUntil > now(), openRide }));
    context.draw(help.rescue ? late.shape(trip, help.rescue) : placeShape(trip.home));
  }

  function rideScreen() {
    const trip = journey();
    if (!trip) return router.swap();
    if (!link && !shown) return router.swap();
    if (link && !shown) {
      const night = context.gazetteer() ? finder.night(trip.start, trip.home) : undefined;
      const { at } = link;
      if (night) {
        // The link names a bus by its minute. If the timetable no longer has it, show the evening.
        const same = night.rides.filter((ride) => Math.floor(ride.legs[0].dep / 60) === Math.floor(at / 60));
        shown = same.sort((a, b) => a.home - b.home)[0];
        if (!shown) return router.swap('answer');
      }
    }
    context.show('ride');
    const ride = shown;
    if (!ride) {
      rideTitle.textContent = `${trip.start.name} to ${trip.home.name}`;
      redraw(rideBody, 'wait', () => [text('p', 'message', failed ? FAILED : 'Finding your buses')]);
      context.draw(placeShape(trip.home));
      return;
    }
    const at = time();
    const night = finder.night(trip.start, trip.home);
    const state = night && tonight(night, at);
    const leaves = clock(ride.legs[0].dep);
    if (ride === state?.last) rideTitle.textContent = `The last bus, ${leaves}`;
    else if (ride === state?.lastDirect) rideTitle.textContent = `The last direct bus, ${leaves}`;
    else rideTitle.textContent = `The ${leaves} bus`;
    const direct = state?.lastDirect;
    const simpler = direct && ride.legs.length > 1 && direct.leave >= at && direct !== ride ? direct : undefined;
    const ahead = ride.leave >= at;
    redraw(rideBody, [ride.leave, ride.home, ahead, simpler?.leave, trip.home.name, trip.start.name].join('|'), () => [
      ...(link ? [text('p', 'lead', `${trip.start.name} to ${trip.home.name}`)] : []),
      stepList(rideSteps(ride, stopName, trip.home.name)),
      ...missedNotes(ride),
      ...(simpler
        ? [group('p', 'rather', text('strong', '', 'Rather not change?'), ' ',
            button('quiet', 'simpler', () => openRide(simpler), `Take the ${clock(simpler.legs[0].dep)} direct bus`))]
        : []),
      sourceLine(context),
      ...(ahead
        ? [group('div', 'actions', button('main', 'remind', () => remindOf(state, ride), icon('bell'), 'Remind me when to leave'))]
        : []),
    ]);
    context.draw(rideShape(context, ride, trip.start, trip.home));
  }

  /** Only when it has to, because moving a field takes the focus out of it. */
  function moveFields(slot: HTMLElement) {
    if (journeyFields.parentElement !== slot) slot.append(journeyFields);
  }

  function showFields() {
    const home = context.home();
    if (document.activeElement !== startInput) startInput.value = start?.name ?? '';
    for (const field of [homeName, inviteHome]) {
      field.textContent = home?.name ?? SEARCH_WORDS;
      field.classList.toggle('empty', !home);
    }
  }

  function welcome() {
    context.show('welcome');
    moveFields(welcomeSlot);
    // On a later visit only one of the two is missing.
    welcomeTitle.textContent = start && context.home() ? 'Change your places' : 'When is your last bus home?';
    welcomeLead.hidden = Boolean(context.home());
    context.draw(start && { ...placeShape(start), marks: [{ ...placeShape(start).marks[0], label: 'You' }] });
  }

  /** Which screen to show when nobody asked for one. */
  function render() {
    if (!open) return;
    showFields();
    const trip = journey();
    const ride = chosen;
    const at = now();
    if (ride && !link && ride !== closed && (screen === 'answer' || screen === 'ride') && !going.riding()) {
      if (ride.leave - at <= HURRY_S && at < ride.legs[0].dep + GRACE_S) {
        router.go('home', 'go');
        return;
      }
    }
    if (screen === 'go') {
      if (!ride || !trip) router.swap();
      else if (at >= ride.legs[0].dep + GRACE_S) missed(ride);
      else {
        const night = finder.night(trip.start, trip.home);
        going.showLeave(ride, night && tonight(night, ride.leave + 1), at);
      }
      return;
    }
    if (screen === 'riding') return going.riding() ? going.showRiding() : router.swap();
    if (screen === 'rescue') return late.hasPlan() ? late.showPlan() : router.swap();
    if (screen === 'ride') {
      // A ride that has gone is no longer an answer, unless someone sent it.
      if (ride && ride === shown && at >= ride.legs[0].dep + GRACE_S) missed(ride);
      else rideScreen();
      return;
    }
    if (screen === 'invite') {
      context.show('invite');
      context.draw(start && placeShape(start));
      return;
    }
    if (screen === 'welcome' || !trip) return welcome();
    moveFields(answerSlot);
    answer(trip);
  }

  function setStart(place: SavedPlace) {
    start = { lat: place.lat, lon: place.lon, name: place.name };
    link = undefined;
    missedUntil = -Infinity;
    [shown, chosen, closed] = [undefined, undefined, undefined];
    late.forget();
    showAll = false;
    journeyMessage.textContent = '';
    if (context.home() && screen === 'welcome') router.go('home', 'answer');
    else render();
  }

  const nameInvitation = ({ name }: SavedPlace) => {
    inviteTitle.textContent = `You're invited ${atPlace(name).replace(/^at/, 'to')} tonight`;
  };
  const describe = (point: Point): SavedPlace => ({ ...point, name: context.gazetteer()?.describe(point) ?? 'Your location' });

  const startSearch = createSearch({
    input: startInput,
    list: byId('at-list'),
    find: (query) => context.gazetteer()?.search(query),
    from: () => context.home(),
    resting: () => start?.name ?? '',
    choose: setStart,
  });
  byId('at-locate').addEventListener('click', () => {
    journeyMessage.textContent = LOCATING;
    locate((point) => setStart(describe(point)), (message) => (journeyMessage.textContent = message));
  });

  const pickHome = () => {
    // Where to go on to is decided once home is known, in `homeChanged`.
    context.chooseHome(() => router.swap(start && context.home() ? 'answer' : 'welcome'));
  };
  byId('home-field').addEventListener('click', pickHome);
  byId('find').addEventListener('click', () => {
    if (!start) {
      journeyMessage.textContent = 'Say where you are first.';
      startSearch.focus();
    } else if (!context.home()) {
      journeyMessage.textContent = 'Say where home is first.';
      byId('home-field').focus();
    } else router.go('home', 'answer');
  });
  byId('to-map').addEventListener('click', () => router.go('map'));

  const invitedHome = () => context.chooseHome(() => router.swap(context.home() ? 'answer' : 'invite'));
  byId('invite-home').addEventListener('click', invitedHome);
  byId('invite-find').addEventListener('click', () => {
    if (context.home()) return router.go('home', 'answer');
    inviteMessage.textContent = 'Say where home is first.';
    byId('invite-home').focus();
  });
  byId('ride-share').addEventListener('click', () => shown && shareRide(shown));

  return {
    /** Opens the view, on a certain screen or wherever the rider is in their evening. */
    show(wanted?: string) {
      if (wanted === undefined && location.hash === '#home') [link, invited] = [undefined, false];
      // Going back counts as closing it, or it would open again at once.
      if (screen === 'go' && wanted !== 'go') closed = chosen;
      open = true;
      screen = wanted ?? (going.riding() ? 'riding' : invited && !context.home() ? 'invite' : link ? 'ride' : 'answer');
      if (screen === 'answer' && !journey()) screen = 'welcome';
      if (screen === 'share' && !hasMessage()) screen = 'answer';
      if (screen === 'remind' && !hasReminder()) screen = 'answer';
      render();
    },
    leave() {
      open = false;
    },
    /** Opens what a link holds. The reader's own places stay as they are. */
    follow(address: Extract<Address, { view: 'ride' | 'meet' }>) {
      shown = undefined;
      if (address.view === 'ride') {
        link = { start: describe(address.from), home: describe(address.to), at: address.at };
        return;
      }
      start = describe(address.place);
      invited = true;
      nameInvitation(start);
    },
    /** Names need the timetable, which may come in after the first screen. */
    ready() {
      if (link) link = { ...link, start: describe(link.start), home: describe(link.home) };
      if (start && invited) {
        start = describe(start);
        nameInvitation(start);
      }
      startSearch.again();
      render();
    },
    /** Looks for the rider if they allowed it before, and otherwise asks them to say where they are. */
    async begin() {
      if (start || link || !context.home()) return;
      if (await mayLocate()) locate((point) => !start && setStart(describe(point)), () => startSearch.focus());
      else if (open && screen === 'welcome') startSearch.focus();
    },
    homeChanged() {
      link = undefined;
      missedUntil = -Infinity;
      [shown, chosen, closed] = [undefined, undefined, undefined];
      late.forget();
      showAll = false;
    },
    start: () => start,
    /** Takes a spot that was tapped on the map behind the first screen. */
    tapped(point: Point) {
      if (open && screen === 'welcome' && !failed) setStart(describe(point));
    },
    fail() {
      failed = true;
      startInput.disabled = true;
      journeyMessage.textContent = FAILED;
      inviteMessage.textContent = FAILED;
      render();
    },
    refresh: render,
  };
}
