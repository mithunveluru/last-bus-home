import { canCatch, type LastBus } from '../engine/lastBuses.ts';
import type { Mode } from '../engine/types.ts';
import { byId, text } from './dom.ts';
import { clock, detail, distance, headline, type Outlook, type Reading } from './format.ts';
import { type Place, tidyName } from './places.ts';

const SHORT_LIST = 5;

const readingBox = byId('reading');
const answer = byId('answer');
const sentence = byId('sentence');
const placesHeading = byId('places-heading');
const places = byId('places');
const busesHeading = byId('buses-heading');
const buses = byId('buses');
const moreBuses = byId<HTMLButtonElement>('more-buses');

export function showReading(reading: Reading): void {
  readingBox.dataset.time = clock(reading.depart);
  answer.textContent = headline(reading);
  sentence.textContent = detail(reading);
}

export function showNoService(nearestStopM: number): void {
  answer.textContent = 'No bus service within walking distance at this time.';
  sentence.textContent =
    `The nearest stop with evening buses is about ${distance(nearestStopM)} away. ` +
    'Move the pin or search for a stop.';
}

export interface PlaceRow {
  place: Place;
  outlook: Outlook;
}

interface Row {
  item: HTMLElement;
  main: HTMLElement;
  more: HTMLElement;
}
const rows = new Map<Place, Row>();

function createRow(place: Place, visit: (place: Place) => void): Row {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'place';
  button.title = `Show ${place.name} on the map`;
  button.addEventListener('click', () => visit(place));
  const more = text('span', 'place-more', '');
  const main = text('span', 'place-main', '');
  const name = text('span', 'place-name', place.name);
  button.append(text('span', 'place-mark', ''), name, main, more);
  item.append(button);
  return { item, main, more };
}

/** Rows are kept between calls so that a change of state can fade instead of flashing. */
export function showPlaces(list: PlaceRow[], mode: Mode, visit: (place: Place) => void): void {
  placesHeading.textContent = mode === 'leave' ? 'Can I still get to' : 'Can I still get home from';
  const wanted = list.map(({ place, outlook }) => {
    const row = rows.get(place) ?? createRow(place, visit);
    rows.set(place, row);
    row.item.dataset.tone = outlook.tone;
    if (row.main.textContent !== outlook.main) row.main.textContent = outlook.main;
    if (row.more.textContent !== outlook.more) row.more.textContent = outlook.more;
    return row.item;
  });
  const same = wanted.length === places.children.length && wanted.every((item, i) => places.children[i] === item);
  if (!same) places.replaceChildren(...wanted);
}

function busRow(bus: LastBus, mode: Mode): HTMLElement {
  const row = document.createElement('li');
  const [, number, variant] = /^(\S+)(.*)$/s.exec(bus.route) ?? ['', bus.route, ''];
  const route = text('span', 'bus-route', number);
  if (variant) route.append(text('small', '', variant));
  const where = text('span', 'bus-where', '');
  where.append(
    text('span', 'bus-place', `${mode === 'leave' ? 'to' : 'from'} ${tidyName(bus.place)}`),
    text('span', 'bus-stop', `${tidyName(bus.stop)}, ${Math.ceil(bus.walkSeconds / 60)} min walk`),
  );
  row.append(route, where, text('span', 'bus-time', clock(bus.time)));
  return row;
}

let expanded = false;

/** Final buses you could still catch at the chosen time, the next to go first. */
export function showLastBuses(list: LastBus[], mode: Mode, depart: number): void {
  const leaving = mode === 'leave';
  busesHeading.textContent = leaving ? 'Last buses from here' : 'Last buses into your area';
  const coming = list.filter((bus) => canCatch(bus, mode, depart)).reverse();
  const shown = expanded ? coming : coming.slice(0, SHORT_LIST);
  if (list.length === 0) {
    buses.replaceChildren(text('li', 'bus-none', 'No stops within a ten minute walk.'));
  } else if (coming.length === 0) {
    buses.replaceChildren(text('li', 'bus-none', `No last buses left to catch at ${clock(depart)}.`));
  } else {
    buses.replaceChildren(...shown.map((bus) => busRow(bus, mode)));
  }
  moreBuses.hidden = coming.length <= SHORT_LIST;
  moreBuses.textContent = expanded ? 'Show fewer' : `Show all ${coming.length}`;
  moreBuses.setAttribute('aria-expanded', String(expanded));
  moreBuses.onclick = () => {
    expanded = !expanded;
    showLastBuses(list, mode, depart);
  };
}
