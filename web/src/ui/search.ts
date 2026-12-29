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
}

/** A text box with a list of matching places, following the ARIA combobox pattern. */
export function createSearch({ input, list, find, from, choose, resting }: SearchOptions): Search {
  let places: Place[] = [];
  let active = -1;
  let quiet = false;
  const invitation = input.placeholder;

  const close = () => {
    list.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };

  const pick = (place: Place) => {
    close();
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
      // Runs before the box loses focus, which would close the list first.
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

  input.addEventListener('focus', () => {
    // Selecting the old name is not enough: a phone puts the cursor back inside it after the tap.
    input.placeholder = resting() || invitation;
    input.value = '';
    if (!quiet) open('');
  });
  input.addEventListener('click', () => {
    if (list.hidden) open('');
  });
  input.addEventListener('input', () => open(input.value));
  input.addEventListener('blur', () => {
    close();
    input.placeholder = invitation;
    input.value = resting();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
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
      if (document.activeElement === input && input.value !== '') open(input.value);
    },
  };
}
