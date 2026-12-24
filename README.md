# Last Bus Home

**When is your last bus home in Chennai?**

[**Open it: last-bus-home.mythserver7.workers.dev**](https://last-bus-home.mythserver7.workers.dev/)

[![A ride home on the map: one bus to a change, then another. Beside it, the last bus home, how long until it leaves, and three ways home.](docs/images/desktop.jpg)](https://last-bus-home.mythserver7.workers.dev/)

Say where you are and where home is. You get the bus, the stop, the time to leave, and what to do if you miss it.

> [!NOTE]
> Times come from a scheduled timetable collected in April 2026. They are not live and **have not been checked against running buses**. This is an independent project, not an MTC service, so confirm your bus before you depend on it.

## What you can do with it

| Tonight | After the last bus | A night out |
|:---:|:---:|:---:|
| ![The last bus home, with three ways to get there](docs/images/phone-8pm.jpg) | ![The last bus has gone: an auto to a stop where buses still run, or a night bus](docs/images/phone-late.jpg) | ![Places in the city with the latest time to leave each one](docs/images/phone-places.jpg) |

- **Find your last bus home**, the last one without a change, and the next one. Each opens step by step, with a plan for every tight change.
- **Be told when to leave.** A reminder goes into your own calendar. Close to the time, the page counts down to your bus.
- **Miss it and still get home.** It looks for a stop a short auto ride away that still has a direct bus, or the next night bus.
- **Plan a night out.** See how late you can stay in each part of the city, and send friends a link to work out their own way home.
- **Watch the city shrink.** The map colours each street by the last time you can leave and still reach it. Drag the time towards midnight and they go grey.
- **Keep your places to yourself.** Everything is worked out on your device. Home is remembered there and nowhere else. There are no accounts, cookies or tracking.

## How it works

1. A Python pipeline reads the published timetable, rejects trips that cannot be right, and packs the evening into under 1 MB.
2. Your browser downloads that once. A background worker finds every ride of the night worth taking between where you are and home, and what is left if you miss a change.
3. For the map, it finds the earliest arrival at every stop, for every five minutes between 8 pm and midnight. Streets are coloured by the last time to leave, with a ten minute walk shaded around each stop you can reach in time.

The map's arrival times are compared stop by stop with a second, separately written version in Python, and the rides home are checked against the map's. The tests fail if either disagrees. For the details, see the [architecture](docs/ARCHITECTURE.md), the [specification](SPEC.md) and the [decision log](docs/DECISIONS.md).

Built with TypeScript, Vite, MapLibre GL JS and Python.

## Run it yourself

You need Python 3.11+, Node 22.19+ and make.

```
make setup    # install pinned dependencies
make dev      # build the timetable and start the site locally
make verify   # run every check: lint, types, unit, routing and browser tests
```

`make build` writes the finished site to `web/dist`, ready for any static host. Set `BASE_PATH=/last-bus-home/` first if it will live under a sub-path. The live site is built from `main` by Cloudflare, using `wrangler.jsonc`.

## Data and its limits

The timetable comes from [UngalSoththu / ChennaiGTFS](https://github.com/ungalsoththu/ChennaiGTFS), a community project that collected it from the MTC app in April 2026.

- Times are scheduled, not live. Buses run late, skip trips or change timetable.
- There is one daily pattern, so Sundays look like weekdays.
- Walking is straight-line distance times 1.3, blind to rivers, rail lines and walls.
- The shaded area is an estimate drawn around real stops, not a service boundary.
- Metro and suburban rail are not included.

[docs/DATA_AUDIT.md](docs/DATA_AUDIT.md) has the measurements. [docs/SPOTCHECK.md](docs/SPOTCHECK.md) lists what a person still has to check before anyone should rely on the times.

## Licences

- **Code:** MIT, see [LICENSE](LICENSE).
- **Timetable:** not covered by that licence. Upstream states ODbL/PDDL in its README and MIT in its LICENSE file, and MTC has published no terms that we found. This repository contains no feed data; the build downloads it. Read D17 in [docs/DECISIONS.md](docs/DECISIONS.md) before publishing the built site.
- **Map:** © OpenStreetMap contributors (ODbL), OpenMapTiles schema, tiles by [OpenFreeMap](https://openfreemap.org).
- **Fonts:** Hanken Grotesk, SIL Open Font License.

## Who made it

**Mithun Veluru**, product engineer in Bengaluru.
[GitHub](https://github.com/mithunveluru), [Portfolio](https://mithunveluru.is-a.dev), [LinkedIn](https://linkedin.com/in/mithunveluru)
