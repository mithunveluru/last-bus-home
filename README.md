# Last Bus Home

**How late can you leave and still get a bus home in Chennai?**

[**Open the map: last-bus-home.mythserver7.workers.dev**](https://last-bus-home.mythserver7.workers.dev/)

[![The map at 10:15 pm. Each street is coloured by the last time you can leave and still reach it. Thin grey streets are already out of reach.](docs/images/desktop.jpg)](https://last-bus-home.mythserver7.workers.dev/)

Chennai gets smaller at night. At 8 pm the buses can take you almost anywhere. By 11 pm, much of the city is out of range. Pick a starting point, drag the time towards midnight, and watch it happen.

> [!NOTE]
> Times come from a scheduled timetable collected in April 2026. They are not live and **have not been checked against running buses**. This is an independent project, not an MTC service, so confirm your bus before you depend on it.

## What you can do with it

| 8:00 pm | 10:45 pm | Your places |
|:---:|:---:|:---:|
| ![Reach at 8 pm](docs/images/phone-8pm.jpg) | ![Reach at 10:45 pm, much smaller](docs/images/phone-late.jpg) | ![A list of places with the time to leave by](docs/images/phone-places.jpg) |

- **See how far you can get.** Each street is coloured by the last time you can leave and still reach it: the darker the blue, the later. Dark pink streets run past midnight. Streets you have lost turn thin and grey.
- **Ask about a place.** "Can I still get to Adyar?" gives you an arrival time and the latest time to leave.
- **Turn it around.** "Get me home" shows where you could be and still make it back.
- **Find the last buses near you**, route by route, with the walk to each stop.
- **Keep your location to yourself.** Everything is worked out on your device. There are no accounts, cookies or tracking.

## How it works

1. A Python pipeline reads the published timetable, rejects trips that cannot be right, and packs the evening into under 1 MB.
2. Your browser downloads that once. A background worker then finds the earliest arrival at every stop, for every five minutes between 8 pm and midnight.
3. The map colours the streets between those stops by the last time to leave, and shades a ten minute walk around each stop you can reach in time.

The routing is compared stop by stop with a second, separately written version in Python, and the tests fail if they ever disagree. For the details, see the [architecture](docs/ARCHITECTURE.md), the [specification](SPEC.md) and the [decision log](docs/DECISIONS.md).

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
