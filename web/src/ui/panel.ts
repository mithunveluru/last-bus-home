import type { LastBus } from '../engine/lastBuses.ts';
import type { Mode } from '../engine/types.ts';
import type { Nearby } from '../worker/messages.ts';
import { byId, text } from './dom.ts';
import { clock, distance, percentOf, describe, type Reading } from './format.ts';

const SHORT_LIST = 5;

const percent = byId('percent');
const percentLabel = byId('percent-label');
const sentence = byId('sentence');
const busesHeading = byId('buses-heading');
const buses = byId('buses');
const moreBuses = byId<HTMLButtonElement>('more-buses');

const NO_SERVICE = 'No bus service within walking distance at this time.';

export function showReading(reading: Reading): void {
  const share = percentOf(reading.now, reading.baseline);
  percent.textContent = share === undefined ? '–' : `${share}%`;
  percentLabel.textContent =
    reading.mode === 'leave' ? 'of your 8 pm reach' : 'of the 8 pm area gets you home';
  sentence.textContent = describe(reading);
}

export function showNoService(nearestStopM: number): void {
  percent.textContent = '0%';
  percentLabel.textContent = 'of Chennai by bus from here';
  sentence.textContent =
    `${NO_SERVICE} The nearest stop with evening buses is about ${distance(nearestStopM)} away ` +
    'in a straight line. Move the pin closer to a main road.';
}

function busRow(bus: LastBus, mode: Mode): HTMLElement {
  const row = document.createElement('li');
  const where = text('span', 'bus-where', '');
  where.append(
    text('span', 'bus-place', `${mode === 'leave' ? 'to' : 'from'} ${bus.place}`),
    text('span', 'bus-stop', `${bus.stop}, ${Math.ceil(bus.walkSeconds / 60)} min walk`),
  );
  row.append(text('span', 'bus-time', clock(bus.time)), text('span', 'bus-route', bus.route), where);
  return row;
}

export function showLastBuses(nearby: Nearby, mode: Mode): void {
  busesHeading.textContent =
    mode === 'leave' ? 'Last buses from near the pin' : 'Last buses arriving near home';
  const list = nearby.lastBuses;
  const fill = (count: number) =>
    buses.replaceChildren(...list.slice(0, count).map((bus) => busRow(bus, mode)));
  if (list.length === 0) {
    buses.replaceChildren(text('li', 'bus-none', 'None within a ten minute walk.'));
  } else {
    fill(SHORT_LIST);
  }
  moreBuses.hidden = list.length <= SHORT_LIST;
  moreBuses.textContent = `Show all ${list.length} last buses`;
  moreBuses.onclick = () => {
    fill(list.length);
    moreBuses.hidden = true;
    // The button is gone, so hand the keyboard to the first row it revealed.
    const next = buses.children[SHORT_LIST] as HTMLElement;
    next.tabIndex = -1;
    next.focus({ preventScroll: true });
  };
}
