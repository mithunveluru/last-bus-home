# Architecture

There is no server. A Python build turns the GTFS feed into a small timetable, and the browser does the rest.

```
GTFS zip (pinned by hash)
  -> pipeline/            validate, select MTC buses, cut to 20:00-26:00
  -> web/public/data/     stops, names, connections, footpaths, trips
  -> web/src/worker/      loads the timetable, answers queries off the main thread
       web/src/engine/    pure routing and raster code
  -> web/src/ui/          map, slider, chart, panel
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

"Get me home" uses the same scan on a mirrored timetable (`reach.ts`). Every hop is reversed, time runs backwards from the arrival deadline, and the boarding buffer moves to the alighting side.

`raster.ts` paints a walking disk around each reached stop onto a 100 m grid that is square in Web Mercator, so the map can draw it as a flat image. `ui/painter.ts` blends one image into the next for display only. Area is summed from the grid with the scale corrected per row.

`network.ts` turns the timetable into the streets on the map: straight links between neighbouring stops, each with the last slider step at which both its ends are in reach.

## Worker protocol

The page sends a `trip` when the pin, mode or limit changes, and a `step` when the slider moves. The worker answers with a `frame` for the current step, the `nearby` bus list, and later a `sweep` with all 49 areas for the chart. Each message carries the trip's number, so answers to an old pin are ignored. The page has at most one frame request open, so a fast drag skips steps instead of queueing them.

## How correctness is checked

`tests/py/reference.py` answers the same questions with a different algorithm, a label-setting search in Python written from the rules rather than from the engine. `test_differential.py` compares both at every stop for 25 random pins in each mode. The toy feed in `tests/fixtures/toy` adds journeys worked out by hand.

## Security

Feed text reaches the page only through `textContent` or MapLibre's `setText`, and lint forbids `innerHTML` and its relatives. The built page has a strict Content-Security-Policy that allows only its own files and the tile host. The worker checks every file for length, order and index range before using it.
