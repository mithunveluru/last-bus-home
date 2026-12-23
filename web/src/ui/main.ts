import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-condensed/latin-600.css';
import './app.css';
import { departureAt, STEP_COUNT, type StepStats } from '../engine/sweep.ts';
import type { Mode } from '../engine/types.ts';
import type { Frame, Nearby, Ready, Request, Response } from '../worker/messages.ts';
import { clearChart, drawChart, moveMarker } from './chart.ts';
import { byId } from './dom.ts';
import { clock } from './format.ts';
import { readLink, type View, writeLink } from './link.ts';
import type { ReachMap } from './map.ts';
import { showLastBuses, showNoService, showReading } from './panel.ts';

const SWEEP_MS = 10_000;
const LINK_DELAY_MS = 400;

const slider = byId<HTMLInputElement>('slider');
const play = byId<HTMLButtonElement>('play');
const time = byId('time');
const status = byId('status');
const notice = byId('notice');
const sentence = byId('sentence');
const legendEnd = byId('legend-end');
const info = byId<HTMLDialogElement>('info');
const options = byId<HTMLFormElement>('options');
const app = byId('app');

const worker = new Worker(new URL('../worker/worker.ts', import.meta.url), { type: 'module' });
const ask = (request: Request) => worker.postMessage(request);

let view: View = readLink(location.hash);
let tripId = 0;
let ready: Ready | undefined;
let map: ReachMap | undefined;
let nearby: Nearby | undefined;
let frame: Frame | undefined;
let frameInFlight = false;
let playing = 0;
let linkTimer = 0;

function setStatus(message: string) {
  status.textContent = message;
  status.hidden = message === '';
}

function saveLink() {
  // Browsers limit how often history may change, and a drag along the slider would exceed it.
  if (linkTimer) return;
  linkTimer = window.setTimeout(() => {
    linkTimer = 0;
    history.replaceState(null, '', writeLink(view));
  }, LINK_DELAY_MS);
}

function showTime() {
  const label = clock(departureAt(view.step));
  slider.value = String(view.step);
  slider.setAttribute('aria-valuetext', label);
  time.textContent = label;
  moveMarker(view.step);
}

function showControls() {
  for (const input of document.querySelectorAll<HTMLInputElement>('input[type=radio]')) {
    input.checked = input.value === (input.name === 'mode' ? view.mode : String(view.maxTravel));
  }
  legendEnd.textContent = `${view.maxTravel / 60} min`;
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
  frameInFlight = true;
  app.setAttribute('aria-busy', 'true');
  clearChart();
  const { lat, lon, mode, maxTravel, step } = view;
  ask({ type: 'trip', id: tripId, trip: { lat, lon, mode, maxTravel }, step });
  saveLink();
}

function render() {
  if (!frame || !nearby) return;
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
  sentence.setAttribute('aria-live', 'polite');
}

function startPlaying() {
  if (view.step === STEP_COUNT - 1) setStep(0);
  play.setAttribute('aria-label', 'Pause');
  play.dataset.playing = 'true';
  // Announcing every step would bury a screen reader user.
  sentence.setAttribute('aria-live', 'off');
  playing = window.setInterval(() => {
    setStep(view.step + 1);
    if (view.step === STEP_COUNT - 1) stopPlaying();
  }, SWEEP_MS / STEP_COUNT);
}

function showFailure(message: string) {
  console.error(message);
  stopPlaying();
  setStatus('The timetable could not be loaded. Check your connection and reload the page.');
  sentence.textContent = '';
  app.setAttribute('aria-busy', 'false');
  slider.disabled = true;
  play.disabled = true;
  for (const input of options.elements) (input as HTMLInputElement).disabled = true;
}

function applySweep(stats: StepStats[]) {
  drawChart(stats);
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
    slider.disabled = false;
    play.disabled = false;
    setStatus('');
  } else if (message.id !== tripId) {
    return;
  } else if (message.type === 'frame') {
    frame = message;
    frameInFlight = false;
    map?.show(frame, view);
    render();
    requestFrame();
  } else if (message.type === 'nearby') {
    nearby = message;
    showLastBuses(nearby, view.mode);
    render();
  } else {
    applySweep(message.stats);
  }
});

slider.addEventListener('input', () => {
  stopPlaying();
  setStep(slider.valueAsNumber);
});
play.addEventListener('click', () => (playing ? stopPlaying() : startPlaying()));

options.addEventListener('change', (event) => {
  const input = event.target as HTMLInputElement;
  if (input.name === 'mode') view.mode = input.value as Mode;
  else view.maxTravel = Number(input.value);
  showControls();
  newTrip();
});

byId('open-info').addEventListener('click', () => info.showModal());
byId('close-info').addEventListener('click', () => info.close());

window.addEventListener('hashchange', () => {
  stopPlaying();
  view = readLink(location.hash);
  showControls();
  map?.movePin(view);
  newTrip();
});

async function startMap() {
  try {
    const { createMap } = await import('./map.ts');
    const created = await createMap(
      view,
      (point) => {
        Object.assign(view, point);
        newTrip();
      },
      (available) => {
        notice.textContent = 'The background map did not load. Reach results still work.';
        notice.hidden = available;
      },
    );
    map = created;
    created.movePin(view);
    if (ready) created.showStops(ready);
    if (frame) created.show(frame, view);
  } catch (error) {
    console.error(error);
    notice.textContent =
      'The map needs WebGL, which this browser does not offer. Figures are for the pin in the link.';
    notice.hidden = false;
  }
}

showControls();
newTrip();
void startMap();
