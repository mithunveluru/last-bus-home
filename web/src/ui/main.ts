import '@fontsource-variable/hanken-grotesk/wght.css';
import './app.css';
import { departureAt, STEP_COUNT, type StepStats } from '../engine/sweep.ts';
import { lastSteps } from '../engine/network.ts';
import { clockTime } from '../engine/reach.ts';
import type { Mode, Point } from '../engine/types.ts';
import type { Frame, Nearby, Ready, Request, Response } from '../worker/messages.ts';
import { byId } from './dom.ts';
import { createFold } from './fold.ts';
import { clock, outlook } from './format.ts';
import { readLink, REGION, type View, writeLink } from './link.ts';
import type { Insets, ReachMap } from './map.ts';
import { still } from './motion.ts';
import { showLastBuses, showNoService, showPlaces, showReading } from './panel.ts';
import { createGazetteer, type Gazetteer, type Place } from './places.ts';
import { createSearch } from './search.ts';
import { drawEvening, moveTo } from './timeline.ts';
import { stepNow } from './tonight.ts';

const SWEEP_MS = 10_000;
const STEP_MS = SWEEP_MS / STEP_COUNT;
const LINK_DELAY_MS = 400;
const TICK_MS = 15_000;
/** Must match the wide layout in app.css. */
const BESIDE = matchMedia('(min-width: 860px), (min-width: 600px) and (max-height: 520px)');

const slider = byId<HTMLInputElement>('slider');
const play = byId<HTMLButtonElement>('play');
const figures = byId('figures');
const half = byId('half');
const when = byId('when');
const limitValue = byId('limit-value');
const askBar = byId('ask');
const sheet = byId('sheet');
const panel = byId('panel');
const evening = byId('evening');
const busesFold = byId('buses-heading');
const status = byId('status');
const notice = byId('notice');
const sentence = byId('sentence');
const reading = byId('reading');
const fromInput = byId<HTMLInputElement>('from');
const fromLabel = byId('from-label');
const placeInput = byId<HTMLInputElement>('add-place');
const fromMessage = byId('from-message');
const answer = byId('answer');
const placesSection = byId('places-section');
const info = byId<HTMLDialogElement>('info');
const options = byId<HTMLFormElement>('options');
const app = byId('app');

const worker = new Worker(new URL('../worker/worker.ts', import.meta.url), { type: 'module' });
const ask = (request: Request) => worker.postMessage(request);

let view: View = readLink(location.hash, new Date());
let tripId = 0;
let ready: Ready | undefined;
let map: ReachMap | undefined;
let nearby: Nearby | undefined;
let frame: Frame | undefined;
let frameInFlight = false;
let playing = 0;
let linkTimer = 0;
let gazetteer: Gazetteer | undefined;
let reached: Uint8Array | undefined;
/** The name shown for the pin: what was searched for, or the nearest stop. */
let fromName = '';
const added: Place[] = [];
let framed = false;
/** Whether someone chose the time. Until then the page follows the clock. */
let chosen = new URLSearchParams(location.hash.slice(1)).has('time');

function setStatus(message: string) {
  status.textContent = message;
  status.hidden = message === '';
}

function saveLink() {
  // Browsers limit how often history may change, and a drag along the slider would exceed it.
  if (linkTimer) return;
  linkTimer = window.setTimeout(() => {
    linkTimer = 0;
    history.replaceState(null, '', writeLink(view, chosen));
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
  when.textContent = view.step > 0 && view.step === stepNow(new Date()) ? 'Leave now' : 'Leave at';
  moveTo(view.step, playing ? STEP_MS : undefined);
}

function showControls() {
  for (const input of document.querySelectorAll<HTMLInputElement>('input[type=radio]')) {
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
  fromName = name ?? gazetteer?.describe(point) ?? '';
  if (document.activeElement !== fromInput) fromInput.value = fromName;
  fromMessage.hidden = true;
  newTrip();
}

function visitPlace(place: Place) {
  // On a phone the list may be covering the map.
  scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
  map?.visit(place.stops);
}

function renderPlaces() {
  // With no bus near the pin, every row would say the same thing.
  placesSection.hidden = nearby?.walkable === 0;
  const works = reached;
  if (!frame || !gazetteer || !works) return;
  const stopCount = frame.travel.length;
  const { travel, step } = frame;
  const suggested = gazetteer.suggested(view).filter(({ name }) => !added.some((p) => p.name === name));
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
  if (!map || !frame) return;
  map.show(frame, view, playing ? STEP_MS : undefined);
  if (!framed) map.frame();
  framed = true;
}

/** Needs the map, the network and the sweep, which can arrive in any order. */
function showStreetsOnMap() {
  if (!map || !ready || !reached) return;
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

function showFailure(message: string) {
  console.error(message);
  stopPlaying();
  setStatus('The timetable could not be loaded. Check your connection and reload the page.');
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
}

worker.addEventListener('error', () => showFailure('the routing worker stopped'));
worker.addEventListener('message', (event: MessageEvent<Response>) => {
  const message = event.data;
  if (message.type === 'failure') {
    showFailure(message.message);
  } else if (message.type === 'ready') {
    ready = message;
    map?.showStops(ready);
    gazetteer = createGazetteer(ready);
    fromName = gazetteer.describe(view);
    fromInput.value = fromName;
    fromInput.disabled = false;
    placeInput.disabled = false;
    slider.disabled = false;
    play.disabled = false;
    setStatus('');
  } else if (message.id !== tripId) {
    return;
  } else if (message.type === 'frame') {
    frame = message;
    frameInFlight = false;
    showOnMap();
    render();
    requestFrame();
  } else if (message.type === 'nearby') {
    nearby = message;
    render();
  } else if (message.type === 'sweep') {
    applySweep(message.stats, message.reached);
  }
});

slider.addEventListener('input', () => {
  chosen = true;
  stopPlaying();
  setStep(slider.valueAsNumber);
});
play.addEventListener('click', () => (playing ? stopPlaying() : startPlaying()));

// The trip limit sits outside the form element, so its changes only bubble as far as the page.
app.addEventListener('change', (event) => {
  const input = event.target as HTMLInputElement;
  if (input.type !== 'radio') return;
  if (input.name === 'mode') view.mode = input.value as Mode;
  else view.maxTravel = Number(input.value);
  showControls();
  newTrip();
});

createFold(busesFold, byId('buses-body'), renderBuses);
createFold(byId('limit-heading'), byId('limit-body'));

byId('open-info').addEventListener('click', () => info.showModal());
byId('close-info').addEventListener('click', () => info.close());

window.addEventListener('hashchange', () => {
  stopPlaying();
  chosen = new URLSearchParams(location.hash.slice(1)).has('time');
  view = readLink(location.hash, new Date());
  showControls();
  map?.movePin(view);
  setPin(view);
});

createSearch({
  input: fromInput,
  list: byId('from-list'),
  find: (query) => gazetteer?.search(query) ?? [],
  from: () => view,
  resting: () => fromName,
  choose: (place) => {
    setPin(place, place.name);
    map?.movePin(place);
  },
});

createSearch({
  input: placeInput,
  list: byId('add-place-list'),
  find: (query) => gazetteer?.search(query) ?? [],
  from: () => view,
  resting: () => '',
  choose: (place) => {
    if (!added.some((known) => known.name === place.name)) added.unshift(place);
    renderPlaces();
    visitPlace(place);
  },
});

function locationFailed(message: string) {
  fromMessage.textContent = message;
  fromMessage.hidden = false;
}

byId('locate').addEventListener('click', () => {
  // Older or insecure contexts lack this, whatever the types say.
  if (!('geolocation' in navigator)) {
    locationFailed('This browser cannot share your location. Search for a stop instead.');
    return;
  }
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      const point = { lat: coords.latitude, lon: coords.longitude };
      const { south, north, west, east } = REGION;
      if (point.lat < south || point.lat > north || point.lon < west || point.lon > east) {
        locationFailed('You seem to be outside Chennai. Search for a stop instead.');
        return;
      }
      setPin(point);
      map?.movePin(point);
    },
    () => locationFailed('Your location is not available. Search for a stop instead.'),
    { maximumAge: 60_000, timeout: 10_000 },
  );
});

/** The parts of the map that the page covers when nothing has been scrolled. */
function insets(): Insets {
  const box = (element: HTMLElement) => element.getBoundingClientRect();
  if (!BESIDE.matches) {
    return { top: box(askBar).bottom, right: 0, bottom: innerHeight - box(sheet).top - scrollY, left: 0 };
  }
  // Held sideways, a phone shows the evening over the map instead of in the panel.
  const over = getComputedStyle(evening).position === 'fixed';
  return { top: 0, right: innerWidth - box(panel).left, bottom: over ? innerHeight - box(evening).top : 0, left: 0 };
}

async function startMap() {
  try {
    const { createMap } = await import('./map.ts');
    const created = await createMap(
      view,
      (point) => {
        setPin(point);
      },
      (available) => {
        notice.textContent = 'The background map did not load. Reach results still work.';
        notice.hidden = available;
      },
      insets,
    );
    map = created;
    created.movePin(view);
    if (ready) created.showStops(ready);
    showStreetsOnMap();
    showOnMap();
  } catch (error) {
    console.error(error);
    notice.textContent =
      'The map needs WebGL, which this browser does not offer. Figures are for the pin in the link.';
    notice.hidden = false;
  }
}

/** Phones stop timers in the background, so the time is also checked when the page comes back. */
function followClock() {
  const now = stepNow(new Date());
  if (!chosen && !document.hidden && now !== view.step) setStep(now);
}
setInterval(followClock, TICK_MS);
document.addEventListener('visibilitychange', followClock);

showControls();
newTrip();
void startMap();
