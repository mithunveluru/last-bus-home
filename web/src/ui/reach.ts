import { departureAt, STEP_COUNT, type StepStats } from '../engine/sweep.ts';
import { lastSteps } from '../engine/network.ts';
import { clockTime } from '../engine/reach.ts';
import type { Mode, Point } from '../engine/types.ts';
import type { Frame, Nearby, Ready, Request, Response } from '../worker/messages.ts';
import { byId } from './dom.ts';
import { createFold } from './fold.ts';
import { clock, outlook } from './format.ts';
import { DEFAULT_VIEW, readLink, type View, writeLink } from './link.ts';
import { LOCATING, locate } from './locate.ts';
import type { Insets, ReachMap } from './map.ts';
import { still } from './motion.ts';
import { showLastBuses, showNoService, showPlaces, showReading } from './panel.ts';
import { FAILED } from './parts.ts';
import type { Gazetteer, Place } from './places.ts';
import type { SavedPlace } from './saved.ts';
import { createSearch } from './search.ts';
import { drawEvening, moveTo } from './timeline.ts';
import { stepNow } from './tonight.ts';

const SWEEP_MS = 10_000;
const STEP_MS = SWEEP_MS / STEP_COUNT;
const LINK_DELAY_MS = 400;

const slider = byId<HTMLInputElement>('slider');
const play = byId<HTMLButtonElement>('play');
const figures = byId('figures');
const half = byId('half');
const when = byId('when');
const limitValue = byId('limit-value');
const askBar = byId('ask');
const sheet = byId('sheet');
const busesFold = byId('buses-heading');
const status = byId('status');
const sentence = byId('sentence');
const reading = byId('reading');
const fromInput = byId<HTMLInputElement>('from');
const fromLabel = byId('from-label');
const placeInput = byId<HTMLInputElement>('add-place');
const fromMessage = byId('from-message');
const answer = byId('answer');
const placesSection = byId('places-section');
const options = byId<HTMLFormElement>('options');
const app = byId('app');

interface Options {
  ask: (request: Request) => void;
  getMap: () => ReachMap | undefined;
  gazetteer: () => Gazetteer | undefined;
  getHome: () => SavedPlace | undefined;
  /** Writes the address of this view, without a new history entry. */
  rename: (hash: string) => void;
  onSweep: () => void;
}

/** The map view: how far the buses go from a pin, by time. The plan view uses its trip as well. */
export function createReach({ ask, getMap, gazetteer, getHome, rename, onSweep }: Options) {
  let tripId = 0;
  let ready: Ready | undefined;
  let view: View = { ...DEFAULT_VIEW };
  /** The rider's own map, put away while the plan view uses the pin for home. */
  let mine: { view: View; name: string; chosen: boolean } | undefined;
  /** Whether they have moved anything on it. Until then it follows home. */
  let touched = false;
  let role: 'map' | 'plan' | undefined;
  let nearby: Nearby | undefined;
  let frame: Frame | undefined;
  let frameInFlight = false;
  let playing = 0;
  let linkTimer = 0;
  let reached: Uint8Array | undefined;
  /** The name shown for the pin: what was searched for, or the nearest stop. */
  let fromName = '';
  const added: Place[] = [];
  let framed = false;
  /** Whether someone chose the time. Until then the page follows the clock. */
  let chosen = false;

  /** Moving the time in the plan view does not make the pin there the rider's own. */
  const touch = () => {
    if (role === 'map') touched = true;
  };

  function setStatus(message: string) {
    status.textContent = message;
    status.hidden = message === '';
  }

  function saveLink() {
    // Browsers limit how often history may change, and a drag along the slider would exceed it.
    if (linkTimer) return;
    linkTimer = window.setTimeout(() => {
      linkTimer = 0;
      if (role === 'map') rename(addressOf(view, chosen));
    }, LINK_DELAY_MS);
  }

  function showTime() {
    const label = clock(departureAt(view.step));
    slider.value = String(view.step);
    slider.setAttribute('aria-valuetext', label);
    // The two halves are set in different sizes. The space belongs to the smaller one.
    const gap = label.indexOf(' ');
    figures.textContent = label.slice(0, gap);
    half.textContent = label.slice(gap);
    if (role === 'plan') when.textContent = 'On the map: leaving at';
    else when.textContent = view.step > 0 && view.step === stepNow(new Date()) ? 'Leave now' : 'Leave at';
    moveTo(view.step, playing ? STEP_MS : undefined);
  }

  function showControls() {
    for (const input of document.querySelectorAll<HTMLInputElement>('#reach input[type=radio]')) {
      input.checked = input.value === (input.name === 'mode' ? view.mode : String(view.maxTravel));
    }
    limitValue.textContent = `${view.maxTravel / 60} min`;
    fromLabel.textContent = view.mode === 'leave' ? 'Leaving from' : 'Home';
    showTime();
  }

  /** Asks for the current step unless an answer is already on its way, so requests never pile up. */
  function requestFrame() {
    if (frameInFlight || frame?.step === view.step) return;
    frameInFlight = true;
    ask({ type: 'step', id: tripId, step: view.step });
  }

  function newTrip() {
    tripId++;
    frame = undefined;
    nearby = undefined;
    reached = undefined;
    frameInFlight = true;
    app.setAttribute('aria-busy', 'true');
    const { lat, lon, mode, maxTravel, step } = view;
    ask({ type: 'trip', id: tripId, trip: { lat, lon, mode, maxTravel }, step });
    saveLink();
  }

  function setPin(point: Point, name?: string) {
    view.lat = point.lat;
    view.lon = point.lon;
    touch();
    fromName = name ?? gazetteer()?.describe(point) ?? '';
    if (document.activeElement !== fromInput) fromInput.value = fromName;
    fromMessage.hidden = true;
    newTrip();
  }

  function visitPlace(place: Place) {
    // On a phone the list may be covering the map.
    scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
    getMap()?.visit(place.stops);
  }

  function renderPlaces() {
    // With no bus near the pin, every row would say the same thing.
    placesSection.hidden = nearby?.walkable === 0;
    const works = reached;
    const known = gazetteer();
    if (!frame || !known || !works) return;
    const stopCount = frame.travel.length;
    const { travel, step } = frame;
    const suggested = known.suggested(view).filter(({ name }) => !added.some((p) => p.name === name));
    const rows = [...added, ...suggested].map((place) => {
      const used = Math.min(...place.stops.map((stop) => travel[stop]));
      const reachable = used !== Infinity;
      const arrive =
        reachable && view.mode === 'leave'
          ? clockTime(view.mode, departureAt(step), view.maxTravel, used)
          : undefined;
      const steps = Array.from({ length: STEP_COUNT }, (_, at) => at).filter((at) =>
        place.stops.some((stop) => works[at * stopCount + stop]),
      );
      return { place, outlook: outlook(step, reachable, steps, arrive, view.maxTravel) };
    });
    showPlaces(rows, view.mode, visitPlace);
  }

  function renderBuses() {
    if (!frame || !nearby) return;
    showLastBuses(nearby.lastBuses, view.mode, departureAt(frame.step));
  }

  function render() {
    if (!frame || !nearby) return;
    renderPlaces();
    renderBuses();
    if (nearby.walkable === 0) {
      showNoService(nearby.nearestStopM);
      return;
    }
    showReading({
      mode: view.mode,
      maxTravel: view.maxTravel,
      depart: departureAt(frame.step),
      now: frame.stats,
      baseline: frame.baseline,
      walkable: nearby.walkable,
    });
  }

  /** The first view frames the whole reach. After that the map is the user's to move. */
  function showOnMap() {
    const map = getMap();
    if (!role || !map || !frame) return;
    map.show(frame, view, playing ? STEP_MS : undefined);
    // In the plan view of a phone the list covers the map, so this waits for the map view.
    framed ||= map.frame();
  }

  /** Needs the map, the network and the sweep, which can arrive in any order. */
  function showStreetsOnMap() {
    const map = getMap();
    if (!role || !map || !ready || !reached) return;
    map.showStreets(lastSteps(ready.network, reached));
  }

  function setStep(step: number) {
    view.step = step;
    showTime();
    requestFrame();
    saveLink();
  }

  function stopPlaying() {
    clearInterval(playing);
    playing = 0;
    play.setAttribute('aria-label', 'Play the evening');
    play.dataset.playing = 'false';
    reading.setAttribute('aria-live', 'polite');
  }

  function startPlaying() {
    chosen = true;
    if (view.step === STEP_COUNT - 1) setStep(0);
    play.setAttribute('aria-label', 'Pause');
    play.dataset.playing = 'true';
    // Announcing every step would bury a screen reader user.
    reading.setAttribute('aria-live', 'off');
    playing = window.setInterval(() => {
      setStep(view.step + 1);
      if (view.step === STEP_COUNT - 1) stopPlaying();
    }, STEP_MS);
  }

  function fail() {
    stopPlaying();
    setStatus(FAILED);
    answer.textContent = '';
    sentence.textContent = '';
    fromInput.disabled = true;
    placeInput.disabled = true;
    app.setAttribute('aria-busy', 'false');
    slider.disabled = true;
    play.disabled = true;
    for (const input of options.elements) (input as HTMLInputElement).disabled = true;
  }

  function applySweep(stats: StepStats[], sweep: Uint8Array) {
    drawEvening(stats);
    reached = sweep;
    showStreetsOnMap();
    renderPlaces();
    app.setAttribute('aria-busy', 'false');
    onSweep();
  }

  function receive(message: Extract<Response, Frame | Nearby | { type: 'sweep' }>) {
    if (message.id !== tripId) return;
    if (message.type === 'frame') {
      frame = message;
      frameInFlight = false;
      showOnMap();
      render();
      requestFrame();
    } else if (message.type === 'nearby') {
      nearby = message;
      render();
    } else {
      applySweep(message.stats, message.reached);
    }
  }

  /** Names and controls wait for the timetable. */
  function start(message: Ready) {
    ready = message;
    if (role) fromName ||= gazetteer()?.describe(view) ?? '';
    fromInput.value = fromName;
    fromInput.disabled = false;
    placeInput.disabled = false;
    slider.disabled = false;
    play.disabled = false;
    setStatus('');
  }

  slider.addEventListener('input', () => {
    chosen = true;
    touch();
    stopPlaying();
    setStep(slider.valueAsNumber);
  });
  play.addEventListener('click', () => (playing ? stopPlaying() : startPlaying()));

  // The trip limit sits outside the form element, so its changes only bubble as far as the page.
  app.addEventListener('change', (event) => {
    const input = event.target as HTMLInputElement;
    if (input.name === 'mode') view.mode = input.value as Mode;
    else if (input.name === 'max') view.maxTravel = Number(input.value);
    else return;
    touch();
    showControls();
    newTrip();
  });

  createFold(busesFold, byId('buses-body'), renderBuses);
  createFold(byId('limit-heading'), byId('limit-body'));

  createSearch({
    input: fromInput,
    list: byId('from-list'),
    find: (query) => gazetteer()?.search(query),
    from: () => view,
    resting: () => fromName,
    choose: (place) => {
      setPin(place, place.name);
      getMap()?.movePin(place);
    },
  });

  createSearch({
    input: placeInput,
    list: byId('add-place-list'),
    find: (query) => gazetteer()?.search(query),
    from: () => view,
    resting: () => '',
    choose: (place) => {
      if (!added.some((known) => known.name === place.name)) added.unshift(place);
      renderPlaces();
      visitPlace(place);
    },
  });

  const say = (message: string) => {
    fromMessage.textContent = message;
    fromMessage.hidden = false;
  };
  byId('locate').addEventListener('click', () => {
    say(LOCATING);
    locate((point) => {
      setPin(point);
      getMap()?.movePin(point);
    }, say);
  });

  const atOwnHome = ({ lat, lon }: Point) => {
    const home = getHome();
    return home !== undefined && Math.abs(home.lat - lat) < 1e-5 && Math.abs(home.lon - lon) < 1e-5;
  };
  /** Home only ever goes into a link that someone asked for. */
  const addressOf = (of: View, timed: boolean) => (atOwnHome(of) ? '#map' : writeLink(of, timed));

  /** Shows a trip, without working it out again if it is the one already there. */
  function load(next: View, name: string) {
    const same =
      tripId > 0 && (['lat', 'lon', 'mode', 'maxTravel'] as const).every((part) => next[part] === view[part]);
    stopPlaying();
    view = { ...next };
    fromName = name || (gazetteer()?.describe(view) ?? '');
    fromInput.value = fromName;
    fromMessage.hidden = true;
    showControls();
    getMap()?.movePin(view);
    if (same) {
      requestFrame();
      showStreetsOnMap();
      showOnMap();
      saveLink();
    } else {
      newTrip();
    }
  }

  /** Phones stop timers in the background, so the time is also checked when the page comes back. */
  function followClock() {
    if (!role) return;
    const now = stepNow(new Date());
    if (!chosen && !document.hidden && now !== view.step) setStep(now);
  }

  /** Puts the rider's own map away, so that the plan view can use the pin. */
  function putAway() {
    if (role === 'map') mine = touched ? { view: { ...view }, name: fromName, chosen } : undefined;
  }

  const atHome = ({ lat, lon }: SavedPlace, step: number): View => ({ ...DEFAULT_VIEW, lat, lon, mode: 'home', step });

  return {
    receive,
    start,
    fail,
    followClock,
    address: () => {
      if (role === 'map') return addressOf(view, chosen);
      return mine ? addressOf(mine.view, mine.chosen) : '#map';
    },

    /** The map view: a link, or the rider's own map, or home if they have one. */
    openMap(hash: string) {
      const parts = new URLSearchParams(hash.slice(1));
      const own = hash === '' || hash === '#map';
      const back = mine && hash === addressOf(mine.view, mine.chosen) ? mine : undefined;
      const already = role === 'map';
      const kept = already ? undefined : back;
      role = 'map';
      if (kept) {
        chosen = kept.chosen;
        load(kept.view, kept.name);
      } else if (own) {
        if (already && atOwnHome(view)) return;
        touched = false;
        chosen = false;
        const [home, step] = [getHome(), stepNow(new Date())];
        load(home ? atHome(home, step) : { ...DEFAULT_VIEW, step }, home?.name ?? '');
      } else {
        touched = true;
        chosen = parts.has('time');
        load(readLink(hash, new Date()), '');
      }
    },

    /** The same map with home as its end, for the plan view. */
    openPlan(home: SavedPlace) {
      putAway();
      if (role !== 'plan') chosen = false;
      role = 'plan';
      load(atHome(home, chosen ? view.step : stepNow(new Date())), home.name);
    },

    leave() {
      putAway();
      clearTimeout(linkTimer);
      linkTimer = 0;
      stopPlaying();
      role = undefined;
    },

    /** Home is somewhere else now, or nowhere. */
    homeChanged() {
      mine = undefined;
      touched = false;
    },

    setPin,
    /** The map has just been made, or is needed again. */
    redraw() {
      getMap()?.movePin(view);
      showStreetsOnMap();
      showOnMap();
    },

    /** Every stop that home can be reached from, step by step, once it is known. */
    sweep: () => {
      const home = getHome();
      if (!reached || !ready || !home || view.mode !== 'home' || !atOwnHome(view)) return undefined;
      return { reached, stops: ready.names.length };
    },

    /** The parts of the map that this view covers on a phone. */
    insets: (): Insets => ({
      top: askBar.getBoundingClientRect().bottom,
      right: 0,
      bottom: innerHeight - sheet.getBoundingClientRect().top - scrollY,
      left: 0,
    }),
  };
}
