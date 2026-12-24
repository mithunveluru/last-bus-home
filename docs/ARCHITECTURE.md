# Architecture

There is no server. A Python build turns the GTFS feed into a small timetable, and the browser does the rest.

```
GTFS zip (pinned by hash)
  -> pipeline/            validate, select MTC buses, cut to 20:00-26:00
  -> web/public/data/     stops, names, connections, footpaths, trips
  -> web/src/worker/      loads the timetable, answers queries off the main thread
       web/src/engine/    pure routing and raster code
  -> web/src/ui/          three views: Get home, Plan, Map
```

## Pipeline

| File | Job |
|---|---|
| `source.py` | Downloads the feed and refuses any file whose SHA-256 is not the pinned one |
| `gtfs.py` | Reads tables, parses times and coordinates, cleans ids |
| `timetable.py` | Rejects bad trips with a reason, builds hops, evening connections and footpaths |
| `build.py` | Numbers everything densely and writes the files plus `build/quality.json` |
| `audit.py`, `spotcheck.py` | Measure the feed for the docs |

Times stay as seconds of the service day and may pass 86,400. The file layout is in SPEC section 4.

## Engine

`scan.ts` is a connection scan: one pass over hops sorted by departure. It keeps two times per stop, the earliest by any means and the earliest by bus. The second matters because walks do not chain, so a bus rider arriving later may still walk on where an earlier walker may not.

"Get home from" uses the same scan on a mirrored timetable (`reach.ts`). Every hop is reversed, time runs backwards from the arrival deadline, and the boarding buffer moves to the alighting side.

`raster.ts` paints a walking disk around each reached stop onto a 100 m grid that is square in Web Mercator, so the map can draw it as a flat image. `ui/painter.ts` blends one image into the next for display only. Area is summed from the grid with the scale corrected per row.

`network.ts` turns the timetable into the streets on the map: straight links between neighbouring stops, each with the last slider step at which both its ends are in reach.

## Worker protocol

The page sends a `trip` when the pin, mode or limit changes, and a `step` when the slider moves. The worker answers with a `frame` for the current step, the `nearby` bus list, and later a `sweep` with all 49 areas for the chart. Each message carries the trip's number, so answers to an old pin are ignored. The page has at most one frame request open, so a fast drag skips steps instead of queueing them.

For Get home the page sends `rides` once per pair of places. The answer holds every ride of the night that is worth taking, found by `rides.ts`, each with what to do if a change is missed. The page keeps it and filters it by the clock, so time passing costs no search. `rescue` asks for the best stop to reach by auto from now. A newer `rides` cancels an older one.

## Views

| File in `ui/` | Job |
|---|---|
| `main.ts` | Wiring: the worker, the one map, which view and screen is open |
| `router.ts`, `link.ts` | History entries and what an address means |
| `home.ts` | Where from, where to, the answer and one ride |
| `going.ts`, `late.ts` | Leaving, being on the bus, and what is left after the last one |
| `plan.ts` | How late each place can be left |
| `reach.ts` | The map view, whose trip Plan also uses |
| `chooser.ts`, `saved.ts` | Setting home, and keeping it on the device |
| `finder.ts`, `choose.ts`, `words.ts`, `steps.ts` | Asking for rides, picking the rows, and wording |

`choose.ts` splits the night before it looks at the clock. Otherwise the last bus would change as the evening went on.

## How correctness is checked

`tests/py/reference.py` answers the same questions with a different algorithm, a label-setting search in Python written from the rules rather than from the engine. `test_differential.py` compares both at every stop for 25 random pins in each mode. The toy feed in `tests/fixtures/toy` adds journeys worked out by hand.

## Security

Feed text reaches the page only through `textContent` or MapLibre's `setText`, and lint forbids `innerHTML` and its relatives. The built page has a strict Content-Security-Policy that allows only its own files and the tile host. The worker checks every file for length, order and index range before using it.
