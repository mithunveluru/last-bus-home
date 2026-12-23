# Data audit (2026-12-23)

Every number under "Measured facts", "The night profile" and "Problems" comes from `make audit`, which writes build/audit.json. The file is pinned in data/SOURCE.json:

- `chennai-unified-gtfs.zip` from https://github.com/ungalsoththu/ChennaiGTFS at commit `af0742dba777f9657ed6fda2046d6c2a721d630b` (2026-10-04)
- 9,822,908 bytes, SHA-256 `140300f401a236106fbc4094ca73c757c391bc9c731c2605b1df5f30b2260bd9`

## Provenance (from the repo page and Mobility Database, not independently verified)

- Maintained by "Ithu Ungal Soththu" (feed_info.txt, version 0.2.0), a community project, not MTC.
- MTC part scraped from the MTC app; collection reported as April 2026 with weekly updates until 2026-04-27. CMRL and Southern Railway parts mirrored from a CUMTA test portal.
- Maintainers say the MTC timetable replaces a CUMTA MTC file that used placeholder departure times (00:00:15) for 4,721 trips. This is why this feed is preferred.
- Mobility Database lists it as "Community Feed" with 2 errors, 3 warnings, 1 info (quality report dated 2026-07-20). Its listed licence link (opendata.iiitd.edu.in/terms) looks unrelated to this feed.
- Licence statement conflict: ODbL/PDDL in the README versus MIT in the repo sidebar.
- No GTFS-Realtime. No MTC fares. MTC shapes are straight lines.

## Files in the zip

agency, calendar, calendar_dates, fare_attributes, fare_rules, feed_info, pathways, routes, shapes, stop_times, stops, transfers, trips.

## Measured facts

| Item | Value |
|---|---|
| Agencies | MTC (id 69), CMRL, SR, all in Asia/Kolkata |
| Routes (all) | 5,402; route_type 3 (bus): 4,611; route_type 1: 791 |
| Trips (all) | 48,435 |
| Stop times: all / MTC / CMRL / SRR | 1,389,081 / 1,360,443 / 12,503 / 16,135 |
| MTC trips with stop times | 47,047 |
| MTC trips by service | MTC-Regular 46,973; MTC-HSC 74; no other service has stop times |
| Stops (all) / used by MTC trips | 6,542 / 5,477 |
| Stops used by MTC outside a rough box, 12.6-13.5 N, 79.9-80.6 E | 59 |
| Lat/lon range of stops used | 12.6148 to 13.49042 N, 79.80188 to 80.33584 E |
| Stops per trip (MTC) | mean 28.9, median 29, max 80 |
| Trip duration (first to last stop) | median 51 min, max 269 min |
| Missing departure times, unknown stop ids, non-increasing trips, zero-time hops | 0 each (MTC) |
| Trips rejected by the pipeline | 0 |
| Trips with the same stops and times as another trip | 1,088 |
| Broken references between trips, stops, routes and services | 0; 28 CMRL routes name an agency that is not listed |
| Straight-line speed per hop, percentiles 1/5/50/95/99/99.9 | 4.1 / 8.4 / 23.9 / 51.8 / 72.1 / 95.3 km/h |
| Hops above 80 km/h / below 3 km/h | 4,834 / 7,196 of 1,313,396 |
| Trip average speed, percentiles 5/25/50/75/95 | 14.1 / 17.5 / 21.2 / 25.6 / 35.6 km/h |

## The night profile (the heart of the product)

MTC trips by hour of first departure (hour: trips): 18: 2,649; 19: 2,529; 20: 2,279; 21: 1,759; 22: 726; 23: 186; 0: 104; 1: 105; 2: 103; 3: 193; 4: 840.

Stop-time events by hour: 20: 70,257; 21: 51,867; 22: 26,024; 23: 5,855; 24: 1,767; 25: 137.

Coverage by hour of stop-time events:

| Hour | Distinct stops served | Routes with service |
|---|---|---|
| 20:00-20:59 | 4,754 | 1,627 |
| 21:00-21:59 | 4,323 | 1,504 |
| 22:00-22:59 | 3,319 | 952 |
| 23:00-23:59 | 1,496 | 308 |
| 24:00-24:59 | 679 | 84 |

Stop-time events from 20:00 onward total about 156 thousand, so a timetable for the product is small.

After midnight the feed uses two codings. Trips that began before midnight run on past 24:00 (1,904 stop times). Trips that begin after midnight are coded from 00:00 of the next service day: 209 trips start before 02:00, with 4,574 stop times. The table above counts only the first kind. The pipeline uses both (decision D10).

Night service looks real rather than an artefact: 912 trips on 525 routes start at 22:00 or later, and departures fall each hour to midnight, then hold at about 100 trip starts an hour until 03:00.

## Problems that need handling

1. **Hostile string in calendar.txt.** One service_id is `MTC-'/><script>alert(1)</script>`. Another, `MTC-test `, ends in a space. No trips use it, but it shows the feed can carry markup. Sanitise all ids, escape all text (SPEC section 8).
2. **Single service pattern.** Nearly everything is `MTC-Regular`, valid 2024-05-01 to 2030-05-01. No weekday/weekend difference can be shown. Services MTC-Weekend, MTC-Hybrid, MTC-test have no stop-time rows.
3. **Times past 24:00 exist** (up to 25:xx). Parse as seconds without wrapping.
4. **Suspect hops.** About 0.37% of hops exceed 80 km/h and about 0.55% fall under 3 km/h on straight-line distance. The fast hops come from 123 stop pairs and the slow ones from 190. Most fast hops are short and look like rounding to whole minutes. One pattern is clearly wrong: 731 mid-trip visits to Thomas Munro Statue that no bus could make. They are skipped, with one similar afternoon visit elsewhere (decision D11). The rest are flagged and kept.
5. **Outlying stops.** 59 used stops fall outside a rough city box. They are real route ends such as Walajabad and Uthukkottai and are kept (decision D12).
6. **Stale or approximate other agencies.** CMRL calendar ends 2021-12-31. Each SRR service is a single daily pattern. Both excluded in v1.
7. **Schedule age.** Data collected April 2026; today is later. Show the collection date in the UI.
8. Context: an older, different Chennai feed once listed on Transitland had stops located in New York. This feed's stops sit in the Chennai region, so that issue does not apply here.

## What this audit did not check

- Whether the timetable matches what buses actually do. That needs the manual check in SPOTCHECK.md.
- Whether routes share stops sensibly (duplicate or twin stops on opposite sides of a road).

## GTFS validator

MobilityData's gtfs-validator 9.0.1 was run by hand on the pinned zip on 2026-12-23. It reports three kinds of error, none in MTC trips: 35 fare rows without an agency (metro fares), and 4 + 15 suburban rail stop times that run backwards across midnight. Its warnings include 1,088 duplicate trips and 90 fast hops, both covered above, and 516 stops that no trip uses.
