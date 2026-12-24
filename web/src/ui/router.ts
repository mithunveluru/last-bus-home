export type ViewName = 'home' | 'plan' | 'map';

interface Entry {
  /** Only the name of a screen. What was on it lives in memory, so that no place is kept in history. */
  screen?: string;
  /** How many entries of this page lie before it. */
  depth: number;
}

export interface Router {
  /** Opens a screen and adds a history entry. Without a screen it opens the view from its start. */
  go(view: ViewName, screen?: string): void;
  /** Shows another screen in place of this one. */
  swap(screen?: string): void;
  back(): void;
  /** Rewrites the address without adding an entry. */
  rename(hash: string): void;
}

interface Options {
  /** Shows what the address and the screen name ask for. */
  open: (hash: string, screen?: string) => void;
  addressOf: (view: ViewName) => string;
  viewNow: () => ViewName;
}

export function createRouter({ open, addressOf, viewNow }: Options): Router {
  let handled = location.hash;
  const entry = (): Entry => ({ depth: 0, ...(history.state as Partial<Entry> | null) });

  function show() {
    handled = location.hash;
    open(location.hash, entry().screen);
  }
  // Following a link inside the page sends both events, and going back may send only the first.
  addEventListener('popstate', show);
  addEventListener('hashchange', () => {
    if (location.hash !== handled) show();
  });

  function swap(screen?: string) {
    history.replaceState({ ...entry(), screen } satisfies Entry, '');
    show();
  }

  return {
    go(view, screen) {
      const hash = screen && view === viewNow() ? location.hash : addressOf(view);
      history.pushState({ screen, depth: entry().depth + 1 } satisfies Entry, '', hash || addressOf(view));
      show();
    },
    swap,
    back() {
      if (entry().depth > 0) history.back();
      else swap();
    },
    rename(hash) {
      history.replaceState(history.state, '', hash);
      handled = location.hash;
    },
  };
}
