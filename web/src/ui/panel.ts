import { canCatch, type LastBus } from '../engine/lastBuses.ts';
import { departureAt, STEP_COUNT } from '../engine/sweep.ts';
import type { Mode } from '../engine/types.ts';
import { byId, text } from './dom.ts';
import { clock, detail, distance, headline, type Reading } from './format.ts';
import { type Place, tidyName } from './places.ts';

const SHORT_LIST = 5;

const answer = byId('answer');
const sentence = byId('sentence');
const placesHeading = byId('places-heading');
const placesArrive = byId('places-arrive');
const places = byId('places');
const busesHeading = byId('buses-heading');
const buses = byId('buses');
const moreBuses = byId<HTMLButtonElement>('more-buses');

export function showReading(reading: Reading): void {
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
  /** Clock time of arrival, when it can be reached now. Only known when leaving from the pin. */
  arrive: number | undefined;
  reachable: boolean;
  /** Last slider step that works, -1 for none, or undefined while it is being worked out. */
  lastStep: number | undefined;
}

function lastChance(lastStep: number | undefined): string {
  if (lastStep === undefined) return '';
  if (lastStep < 0) return 'No bus';
  return lastStep === STEP_COUNT - 1 ? 'After 12 am' : clock(departureAt(lastStep));
}

export function showPlaces(
  rows: PlaceRow[],
  mode: Mode,
  step: number,
  visit: (place: Place) => void,
): void {
  const leaving = mode === 'leave';
  placesHeading.textContent = leaving ? 'Can I still get to' : 'Can I still get home from';
  placesArrive.textContent = leaving ? 'Arrive' : 'Now';
  places.replaceChildren(
    ...rows.map(({ place, arrive, reachable, lastStep }) => {
      const row = document.createElement('tr');
      row.className = reachable ? 'in' : 'out';
      const name = document.createElement('th');
      name.scope = 'row';
      const go = text('button', 'place', place.name) as HTMLButtonElement;
      go.type = 'button';
      go.title = `Show ${place.name} on the map`;
      go.addEventListener('click', () => visit(place));
      name.append(go);
      let status = 'Yes';
      if (arrive !== undefined) status = clock(arrive);
      const gone = lastStep !== undefined && lastStep < step && lastStep >= 0;
      if (!reachable) status = gone ? 'Too late' : 'Not now';
      row.append(name, text('td', 'arrive', status), text('td', 'leave-by', lastChance(lastStep)));
      return row;
    }),
  );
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
