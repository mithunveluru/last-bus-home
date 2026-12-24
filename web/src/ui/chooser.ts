import type { Point } from '../engine/types.ts';
import { byId } from './dom.ts';
import type { Gazetteer } from './places.ts';
import { canKeep, forgetHome, savedHome, type SavedPlace, saveHome } from './saved.ts';
import { createSearch } from './search.ts';

const input = byId<HTMLInputElement>('home-input');
const promise = byId('home-promise');
const forget = byId('forget-home');
const pointedName = byId('pointed-name');
const usePointed = byId<HTMLButtonElement>('use-pointed');

interface Options {
  gazetteer: () => Gazetteer | undefined;
  /** Where distances in the list are measured from. */
  from: () => Point | undefined;
  /** Opens the screen for pointing at the map. */
  point: () => void;
  /** Called when home was set, or forgotten. */
  changed: () => void;
}

export interface Chooser {
  home(): SavedPlace | undefined;
  /** Called when the timetable is in. */
  ready(): void;
  /** Gets the search ready each time it is opened. */
  open(): void;
  /** Takes a spot that was tapped on the map. */
  pointed(point: Point): void;
}

/** The two screens that set home: a search, and the map. */
export function createChooser({ gazetteer, from, point, changed }: Options): Chooser {
  let home = savedHome();
  let kept = canKeep();
  let spot: SavedPlace | undefined;

  const set = ({ lat, lon, name }: SavedPlace) => {
    home = { lat, lon, name };
    kept = saveHome(home);
    changed();
  };

  const search = createSearch({
    input,
    list: byId('home-list'),
    find: (query) => gazetteer()?.search(query),
    from,
    resting: () => home?.name ?? '',
    choose: set,
  });

  const pointer = byId('point-home');
  // The list would close first and move these from under the finger.
  for (const below of [pointer, forget]) below.addEventListener('pointerdown', (event) => event.preventDefault());
  pointer.addEventListener('click', point);
  usePointed.addEventListener('click', () => {
    if (spot) set(spot);
  });
  forget.addEventListener('click', () => {
    forgetHome();
    home = undefined;
    input.value = '';
    changed();
  });

  return {
    home: () => home,
    ready: () => search.again(),
    open() {
      input.value = home?.name ?? '';
      promise.hidden = !kept;
      forget.hidden = !home;
      spot = undefined;
      usePointed.disabled = true;
      pointedName.textContent = 'Tap the map where home is.';
    },
    pointed(place) {
      spot = { ...place, name: gazetteer()?.describe(place) ?? 'Pin on the map' };
      pointedName.textContent = spot.name;
      usePointed.disabled = false;
    },
  };
}
