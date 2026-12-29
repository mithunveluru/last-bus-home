import { type Point } from '../engine/types.ts';
import { distanceM } from '../engine/walk.ts';
import { text } from './dom.ts';
import { distance } from './format.ts';
import type { Place } from './places.ts';

interface SearchOptions {
  input: HTMLInputElement;
  list: HTMLElement;
  /** Nothing at all means that the timetable is not in yet. */
  find: (query: string) => Place[] | undefined;
  /** Distances in the list are measured from here. Without it none are shown. */
  from: () => Point | undefined;
  choose: (place: Place) => void;
  /** What the box shows when it is left without choosing. */
  resting: () => string;
}

export interface Search {
  /** Puts the cursor in the box, but leaves the list closed until someone types or taps. */
  focus(): void;
  /** Looks again, for words typed before the timetable was in. */
  again(): void;
  /** Whether someone is still choosing, also when the keyboard is away. */
  busy(): boolean;
}

/** The click of a tap comes a little after the finger has left. */
const CLICK_MS = 400;

/** A text box with a list of matching places, following the ARIA combobox pattern. */
export function createSearch({ input, list, find, from, choose, resting }: SearchOptions): Search {
  let places: Place[] = [];
  let active = -1;
  let quiet = false;
  /** From entering the box until a place is chosen or something else is used. */
  let choosing = false;
  /** While a finger is on the list it must not change, or the tap would miss. */
  let held = false;
  let waiting = false;
  const invitation = input.placeholder;

  const close = () => {
    list.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };

  const pick = (place: Place) => {
    held = waiting = choosing = false;
    close();
    input.placeholder = invitation;
    choose(place);
    input.value = resting();
    input.blur();
  };

  const highlight = (next: number) => {
    active = next;
    [...list.children].forEach((item, i) => item.setAttribute('aria-selected', String(i === active)));
    input.setAttribute('aria-activedescendant', `${list.id}-${active}`);
    list.children[active]?.scrollIntoView({ block: 'nearest' });
  };

  const open = (query: string) => {
    if (held) {
      waiting = true;
      return;
    }
    const found = find(query);
    if (!found) return;
    places = found;
    active = -1;
    input.removeAttribute('aria-activedescendant');
    const items: HTMLElement[] = places.map((place, i) => {
      const item = document.createElement('li');
      item.id = `${list.id}-${i}`;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', 'false');
      const label = text('span', 'option-name', place.name);
      if (place.hint) label.append(text('small', '', ` ${place.hint}`));
      const here = from();
      item.append(label, text('span', 'option-away', here ? distance(distanceM(here, place)) : ''));
      // Keeps the cursor in the box.
      item.addEventListener('pointerdown', (event) => event.preventDefault());
      item.addEventListener('click', () => pick(place));
      return item;
    });
    if (items.length === 0) {
      const none = text('li', 'option-none', 'No bus stop with that name. Try a nearby area.');
      none.setAttribute('role', 'option');
      none.setAttribute('aria-disabled', 'true');
      items.push(none);
    }
    list.replaceChildren(...items);
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };

  const enter = () => {
    if (choosing) return;
    choosing = true;
    // Selecting the old name is not enough: a phone puts the cursor back inside it after the tap.
    input.placeholder = resting() || invitation;
    input.value = '';
  };

  const leave = () => {
    if (!choosing) return;
    choosing = false;
    close();
    input.placeholder = invitation;
    input.value = resting();
    input.blur();
  };

  const release = () => {
    held = false;
    if (waiting && choosing) open(input.value);
    waiting = false;
  };
  list.addEventListener('pointerdown', () => (held = true));
  list.addEventListener('pointerup', () => setTimeout(release, CLICK_MS));
  list.addEventListener('pointercancel', release);

  // Losing the focus does not count as leaving: a phone also takes it away when its keyboard closes.
  const elsewhere = ({ target }: Event) => target !== input && !list.contains(target as Node);
  document.addEventListener('focusin', (event) => {
    if (elsewhere(event)) leave();
  });
  // Before the button's own work, which may be to come back here.
  document.addEventListener('click', (event) => {
    if (elsewhere(event)) leave();
  }, true);
  // An iPhone sends no click for plain parts of the page. Scrolling ends in a cancel instead.
  document.addEventListener('pointerup', (event) => {
    if (elsewhere(event) && !(event.target as Element).closest('button, a, label')) leave();
  });

  input.addEventListener('focus', () => {
    enter();
    if (!quiet) open(input.value);
  });
  input.addEventListener('click', () => {
    enter();
    if (list.hidden) open(input.value);
  });
  input.addEventListener('input', () => {
    choosing = true;
    open(input.value);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      choosing = false;
      input.value = resting();
      input.select();
      close();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const place = places[Math.max(active, 0)];
      if (!list.hidden && place) pick(place);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (list.hidden) open('');
      if (places.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      highlight(active < 0 && step < 0 ? places.length - 1 : (active + step + places.length) % places.length);
    }
  });

  return {
    focus() {
      quiet = true;
      input.focus();
      quiet = false;
    },
    again() {
      if (choosing && input.value !== '') open(input.value);
    },
    busy: () => choosing,
  };
}
