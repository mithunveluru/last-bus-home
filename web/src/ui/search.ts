import { type Point } from '../engine/types.ts';
import { distanceM } from '../engine/walk.ts';
import { text } from './dom.ts';
import { distance } from './format.ts';
import type { Place } from './places.ts';

interface SearchOptions {
  input: HTMLInputElement;
  list: HTMLElement;
  find: (query: string) => Place[];
  /** Distances in the list are measured from here. */
  from: () => Point;
  choose: (place: Place) => void;
  /** What the box shows when it is left without choosing. */
  resting: () => string;
}

/** A text box with a list of matching places, following the ARIA combobox pattern. */
export function createSearch({ input, list, find, from, choose, resting }: SearchOptions): void {
  let places: Place[] = [];
  let active = -1;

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
    places = find(query);
    active = -1;
    input.removeAttribute('aria-activedescendant');
    const items: HTMLElement[] = places.map((place, i) => {
      const item = document.createElement('li');
      item.id = `${list.id}-${i}`;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', 'false');
      const label = text('span', 'option-name', place.name);
      if (place.hint) label.append(text('small', '', ` ${place.hint}`));
      item.append(
        label,
        text('span', 'option-away', distance(distanceM(from(), place))),
      );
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
    input.select();
    open('');
  });
  input.addEventListener('input', () => open(input.value));
  input.addEventListener('blur', () => {
    close();
    input.value = resting();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      input.value = resting();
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
}
