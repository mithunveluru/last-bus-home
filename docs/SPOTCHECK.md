# Spot check against real buses

**Status: not done.** The timetable behind this app has not been compared with live MTC operations. Nobody should rely on it until this sheet is filled in.

## What to check

The table lists the last scheduled bus on several routes at three terminals, taken from the pinned feed by `python -m pipeline.spotcheck`. Times are 24-hour.

| # | Terminal | Route | Leaves | Towards | Midway stop | Midway | Arrives | Result |
|---|---|---|---|---|---|---|---|---|
| 1 | Koyambedu (CMBT) | 121C | 23:55 | Ennore Bus Terminus | Mathur Gate | 00:38 | 01:13 | | |
| 2 | Koyambedu (CMBT) | 27B CT | 23:55 | Triplicane | Tuberculosis Institude Or R T O Office Chetpet | 00:11 | 00:32 | | |
| 3 | Koyambedu (CMBT) | 70T | 23:55 | Kilambakkam Bus Terminus | Meeanambakkam International Airport | 00:29 | 01:05 | | |
| 4 | Koyambedu (CMBT) | 70V R1 | 23:55 | Kilambakkam Bus Terminus | Thirusoolam National Airport | 00:25 | 00:49 | | |
| 5 | Koyambedu (CMBT) | 27B | 23:50 | Avadi Bus Terminus | Ambattur Industrial Estate | 00:09 | 00:30 | | |
| 6 | T. Nagar | 51A | 23:20 | Kilambakkam Bus Terminus | Thirusoolam National Airport | 23:49 | 00:27 | | |
| 7 | T. Nagar | 54S CT | 23:00 | M.G.R.Koyambedu Bus Terminus | Power House Kodambakkam | 23:17 | 23:28 | | |
| 8 | T. Nagar | 45ACt | 22:50 | Saidapet Depot | Saidapet Metro | 23:00 | 23:06 | | |
| 9 | T. Nagar | 51A CT | 22:50 | Tambaram West | Balaji Nagar | 23:26 | 00:00 | | |
| 10 | T. Nagar | 51A CT5 | 22:50 | Saidapet Depot | Saidapet Veterinary Hospital Or Raja Hostel | 22:55 | 22:58 | | |
| 11 | Tambaram West | 515B | 23:25 | M.G.R.Koyambedu Bus Terminus | Alandur | 00:07 | 00:37 | | |
| 12 | Tambaram West | 99A CT3 | 23:25 | Perumbakkam Bus Terminus | Medavakkam | 23:42 | 00:18 | | |
| 13 | Tambaram West | 99A | 23:00 | Shozhinganallur | Prince College | 23:13 | 23:30 | | |
| 14 | Tambaram West | 500 | 22:50 | Chengalpet | Srm College | 23:18 | 23:42 | | |

## How to check

1. Open the live MTC app (Chennai Bus) on an evening when buses run normally. Note the date and weekday.
2. For each row, look up the route from the terminal and find the last departure in that direction.
3. Compare the departure time, then the time at the midway stop.
4. Where you can, confirm at the terminal: the timetable board, the time keeper's office, or the bus itself.
5. Write one of these in Result: `match` (within 5 minutes), `late` or `early` with the minutes, `no such trip`, or `route changed`.
6. In the app, set the pin on the terminal and confirm the same bus appears under "Last buses from near the pin".

At least 10 rows from all three terminals need a result.

## Record

| Row | Date and weekday | Checked with (app, board, in person) | Time found | Difference | Notes |
|---|---|---|---|---|---|
| | | | | | |

## What to do with the result

- All or nearly all match: note the date in the info panel and in this file.
- A steady shift or missing trips: the feed is out of date. Look for a newer upstream version, or say so in the info panel.
- One route wrong: report it upstream with the evidence.

## Other checks a person must make before a public launch

- **Timetable licence.** Not settled. See D17 in DECISIONS.md. Ask the feed's maintainers which licence they intend, and consider asking MTC.
- **Map tiles.** OpenFreeMap allows this use today without a key and promises no uptime. Read its terms again before launch. See D18.
- **Hosting.** Any static host works. Serve over HTTPS. For a sub-path such as GitHub Pages, build with `BASE_PATH=/last-bus-home/ npm run build`. If the host allows headers, also send `X-Content-Type-Options: nosniff` and `Content-Security-Policy: frame-ancestors 'none'`, which a page cannot set for itself.
- **Lighthouse on the deployed page** (SPEC A7): performance at least 85 and accessibility at least 95 with the mobile profile.
- **A real phone.** Try the slider, the pin and the info panel on at least one Android phone and one iPhone. Automated tests run only in Chromium.
