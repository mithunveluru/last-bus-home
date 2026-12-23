# Last Bus Home

How much of Chennai can you still reach by bus as the night goes on? Drop a pin, slide the clock from 8 pm to midnight, and watch the city shrink.

It shows how the scheduled MTC bus network winds down in the evening. It is not a journey planner, and its timetable has **not been checked against running buses**.

## What it does

- Shades everywhere you can get to within 60, 90 or 120 minutes, coloured by travel time, with what you have lost since 8 pm in faint red.
- Answers "can I still get to T. Nagar?" for familiar areas and any stop you search for, with the arrival time and the last departure that works.
- States the stops, area and share of your 8 pm reach at each moment, with a chart for the whole evening.
- "Get me home" turns it around: where could you set off from and still make it back to the pin?
- Lists the last scheduled bus of each route near the pin.
- Runs entirely in the browser. Your location and searches never leave your device.

## Run it

You need Python 3.11+, Node 22.19+ and make.

```
make setup    # install pinned dependencies
make dev      # build the timetable and start the dev server
```

`make build` writes the production site to `web/dist`, ready for any static host. Set `BASE_PATH=/last-bus-home/` first if it will live under a sub-path.

## Check it

`make verify` rebuilds the timetable and runs lint, type checks, a dependency audit, unit tests, a comparison with an independent routing implementation, and browser tests. `make bench` times the engine and `make lighthouse` scores the page.

## How it works

A Python pipeline reads a pinned GTFS feed, rejects bad trips with a reason, and writes a timetable of under 1 MB compressed. In the browser, a Web Worker runs the Connection Scan Algorithm on it for each slider position. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [SPEC.md](SPEC.md) and [docs/DECISIONS.md](docs/DECISIONS.md).

## Data and its limits

The timetable comes from [UngalSoththu / ChennaiGTFS](https://github.com/ungalsoththu/ChennaiGTFS), a community project that collected it from the MTC app in April 2026.

- Times are scheduled, not live. Buses run late, skip trips or change timetable.
- There is one daily pattern, so Sundays look like weekdays.
- Walking is straight-line distance times 1.3, blind to rivers, rail lines and walls.
- The shaded area is an estimate drawn around real stops, not a service boundary.
- Metro and suburban rail are not included.

[docs/DATA_AUDIT.md](docs/DATA_AUDIT.md) has the measurements. [docs/SPOTCHECK.md](docs/SPOTCHECK.md) lists what a person still has to check before a public launch.

## Licences

- **Code:** MIT, see [LICENSE](LICENSE).
- **Timetable:** not covered by that licence. Upstream states ODbL/PDDL in its README and MIT in its LICENSE file, and MTC has published no terms that we found. This repository contains no feed data; the build downloads it. Read D17 in [docs/DECISIONS.md](docs/DECISIONS.md) before publishing the built site.
- **Map:** © OpenStreetMap contributors (ODbL), OpenMapTiles schema, tiles by [OpenFreeMap](https://openfreemap.org).
- **Fonts:** Anek Latin, SIL Open Font License.
