import '@fontsource-variable/hanken-grotesk/wght.css';
import './app.css';
import { distanceM } from '../engine/walk.ts';
import type { Point } from '../engine/types.ts';
import type { Ready, Request, Response } from '../worker/messages.ts';
import { createChooser } from './chooser.ts';
import type { Context } from './context.ts';
import { byId } from './dom.ts';
import { createFinder } from './finder.ts';
import { createHome } from './home.ts';
import { DEFAULT_VIEW, readAddress } from './link.ts';
import type { Insets, ReachMap } from './map.ts';
import { createGazetteer, type Gazetteer, tidyName } from './places.ts';
import { createPlan } from './plan.ts';
import { createReach } from './reach.ts';
import { createReminders, setReminder } from './remind.ts';
import type { RouteShape } from './route.ts';
import { createRouter, type ViewName } from './router.ts';
import { setMessage } from './share.ts';
import { serviceNow } from './tonight.ts';

const TICK_MS = 15_000;
/** Must match the wide layout in app.css. */
const BESIDE = matchMedia('(min-width: 860px), (min-width: 600px) and (max-height: 520px)');

const app = byId('app');
const panel = byId('panel');
const notice = byId('notice');
const evening = byId('evening');
const key = byId('key');
const info = byId<HTMLDialogElement>('info');
const screens = [...document.querySelectorAll<HTMLElement>('[data-screen]')];
const tabs = [...document.querySelectorAll<HTMLAnchorElement>('#views a')];

const worker = new Worker(new URL('../worker/worker.ts', import.meta.url), { type: 'module' });
const ask = (request: Request) => worker.postMessage(request);

let view: ViewName = 'home';
let ready: Ready | undefined;
let gazetteer: Gazetteer | undefined;
let map: ReachMap | undefined;
let shape: RouteShape | undefined;
let drawn = '';
let modeNow: { pin: boolean; quiet: boolean } | undefined;
/** What to do once home is chosen. */
let afterHome: (() => void) | undefined;
/** The address whose places are in use, so that going back does not read it again. */
let followed = '';
/** False while the first screen is being chosen. */
let started = false;

const views = () => [home, plan];
const refresh = () => {
  for (const each of views()) each.refresh();
};

const finder = createFinder(ask, refresh);
const router = createRouter({
  open,
  addressOf: (name) => (name === 'map' ? reach.address() : `#${name}`),
  viewNow: () => view,
});
const chooser = createChooser({
  gazetteer: () => gazetteer,
  from: () => home.start(),
  point: () => router.go(view, 'point'),
  changed() {
    home.homeChanged();
    reach.homeChanged();
    const next = afterHome;
    afterHome = undefined;
    if (next) next();
    else router.swap();
  },
});
const reach = createReach({
  ask,
  getMap: () => map,
  gazetteer: () => gazetteer,
  getHome: chooser.home,
  rename: router.rename,
  onSweep: () => plan.refresh(),
});

const context: Context = {
  router,
  finder,
  gazetteer: () => gazetteer,
  now: () => serviceNow(new Date()),
  stopName: (stop) => tidyName(ready?.names[stop] ?? ''),
  stopAt: (stop) => ({ lat: ready?.lat[stop] ?? 0, lon: ready?.lon[stop] ?? 0 }),
  nearestStopM: (point) =>
    ready ? ready.lat.reduce((least, lat, i) => Math.min(least, distanceM(point, { lat, lon: ready?.lon[i] ?? 0 })), Infinity) : Infinity,
  home: chooser.home,
  chooseHome(then) {
    afterHome = then;
    router.go(view, 'choose');
  },
  share(message) {
    setMessage(message);
    router.go(view, 'share');
  },
  remind(reminder) {
    setReminder(reminder);
    router.go(view, 'remind');
  },
  show,
  draw(next) {
    shape = next;
    drawRoute();
  },
  openAbout: () => info.showModal(),
};
const home = createHome(context);
const plan = createPlan(context, { sweep: reach.sweep });
createReminders(context);

/** Redrawing the map is slow on a phone, so the screen that was asked for is painted first. */
let mapWork = 0;
function drawRoute() {
  cancelAnimationFrame(mapWork);
  mapWork = requestAnimationFrame(() => setTimeout(updateMap));
}

function updateMap() {
  if (!map) return;
  const mode = mapMode();
  if (mode.pin !== modeNow?.pin || mode.quiet !== modeNow.quiet) map.setMode(mode);
  modeNow = mode;
  if (view === 'map' || app.dataset.at === 'point') {
    if (drawn) map.showRoute(undefined);
    drawn = '';
    return;
  }
  // The same route in a different window has to be framed again.
  const now = JSON.stringify([shape, app.dataset.at, app.dataset.kind, innerWidth, innerHeight]);
  if (now === drawn) return;
  drawn = now;
  map.showRoute(shape);
}

/** The reach is only drawn for the map, and behind the list of places. */
const mapMode = () => ({
  pin: view === 'map' || app.dataset.at === 'point',
  quiet: view !== 'map' && app.dataset.at !== 'stay',
});

/** Puts one screen in the page and the others away. */
function show(name: string, kind = '') {
  const before = app.dataset.at;
  app.dataset.view = view;
  app.dataset.at = name;
  app.dataset.kind = kind;
  for (const screen of screens) screen.hidden = screen.dataset.screen !== name;
  for (const tab of tabs) {
    if (tab.dataset.view === view) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  if (before === name) return;
  // These two are for using the map, so it has to be ready for the first tap.
  if (view === 'map' || name === 'point') updateMap();
  else drawRoute();
  if (before === undefined) return;
  scrollTo(0, 0);
  const screen = screens.find((each) => each.dataset.screen === name);
  screen?.scrollTo(0, 0);
  const first = screen?.querySelector<HTMLElement>('[data-first]') ?? screen?.querySelector<HTMLElement>('h1');
  first?.focus({ preventScroll: true });
}

function open(hash: string, screen?: string) {
  const address = readAddress(hash);
  const next: ViewName = address.view === 'ride' || address.view === 'meet' ? 'home' : address.view;
  if (next !== 'home') home.leave();
  if (next !== 'plan') plan.leave();
  if (next === 'home') reach.leave();
  view = next;

  if (screen === 'choose') chooser.open();
  if (screen === 'choose' || screen === 'point' || screen === 'remind' || screen === 'share') {
    // After a reload there is nothing to send or to be reminded of, and no one waiting for a home.
    if (started) {
      home.leave();
      plan.leave();
      return show(screen);
    }
    screen = undefined;
  }
  if (address.view === 'map') {
    byId('evening-map').after(evening, key);
    show('map');
    reach.openMap(hash);
  } else if (address.view === 'plan') {
    byId('evening-plan').after(evening, key);
    const own = chooser.home();
    if (own) reach.openPlan(own);
    else reach.leave();
    plan.show(screen);
    if (!own) idle();
  } else {
    if ((address.view === 'ride' || address.view === 'meet') && followed !== hash) {
      followed = hash;
      home.follow(address);
    }
    if (address.view === 'home') followed = '';
    home.show(screen);
    idle();
  }
}

/** Without a trip to wait for, the page is ready as soon as the timetable is. */
function idle() {
  if (ready) app.setAttribute('aria-busy', 'false');
}

for (const tab of tabs) {
  tab.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    const name = tab.dataset.view as ViewName;
    if (name !== view || name !== 'map') router.go(name);
  });
}
for (const back of document.querySelectorAll('[data-back]')) back.addEventListener('click', () => router.back());
for (const about of document.querySelectorAll('[data-about]')) about.addEventListener('click', () => info.showModal());
byId('close-info').addEventListener('click', () => info.close());

function fail(message: string) {
  console.error(message);
  reach.fail();
  for (const each of views()) each.fail();
}
worker.addEventListener('error', () => fail('the routing worker stopped'));
worker.addEventListener('message', ({ data: message }: MessageEvent<Response>) => {
  if (message.type === 'failure') fail(message.message);
  else if (message.type === 'rides' || message.type === 'rescue') finder.receive(message);
  else if (message.type === 'ready') {
    ready = message;
    gazetteer = createGazetteer(message);
    map?.showStops(message);
    reach.start(message);
    home.ready();
    chooser.ready();
    plan.refresh();
    // The map, and the list once there is a home, are ready when their first sweep is.
    if (view === 'home' || (view === 'plan' && !chooser.home())) idle();
  } else reach.receive(message);
});

/** The parts of the map that the page covers when nothing has been scrolled. */
function insets(): Insets {
  const box = (element: Element) => element.getBoundingClientRect();
  if (BESIDE.matches) {
    // Held sideways, a phone shows the evening over the map instead of in the panel.
    const over = getComputedStyle(evening).position === 'fixed' && box(evening).height > 0;
    return { top: 0, right: innerWidth - box(panel).left, bottom: over ? innerHeight - box(evening).top : 0, left: 0 };
  }
  if (view === 'map') return reach.insets();
  const screen = screens.find((each) => !each.hidden);
  const bar = screen?.querySelector('.bar');
  const top = bar && getComputedStyle(bar).position === 'fixed' ? box(bar).bottom : 0;
  return { top, right: 0, bottom: screen ? innerHeight - box(screen).top - scrollY : 0, left: 0 };
}

async function startMap() {
  try {
    const { createMap } = await import('./map.ts');
    const created = await createMap(
      DEFAULT_VIEW,
      (point: Point) => {
        if (view === 'map') reach.setPin(point);
        else chooser.pointed(point);
      },
      (available) => {
        notice.textContent = 'The background map did not load. Reach results still work.';
        notice.hidden = available;
      },
      insets,
      (point) => home.tapped(point),
    );
    map = created;
    if (ready) created.showStops(ready);
    updateMap();
    if (view !== 'home') reach.redraw();
  } catch (error) {
    console.error(error);
    app.dataset.map = 'none';
    byId('point-home').hidden = true;
    notice.textContent =
      'The map needs WebGL, which this browser does not offer. Figures are for the pin in the link.';
    notice.hidden = false;
  }
}

/** Phones stop timers in the background, so the clock is also looked at when the page comes back. */
function tick() {
  if (document.hidden) return;
  reach.followClock();
  refresh();
}
setInterval(tick, TICK_MS);
document.addEventListener('visibilitychange', tick);
addEventListener('resize', drawRoute);

open(location.hash, (history.state as { screen?: string } | null)?.screen);
started = true;
void home.begin();
void startMap();
