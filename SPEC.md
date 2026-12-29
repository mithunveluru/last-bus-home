# SPEC: Last Bus Home

Status: v1. This file is the source of truth. If code and SPEC disagree, fix one and log it in docs/DECISIONS.md.

## 1. Purpose

Drop a pin on a map of Chennai. A time slider runs from 8:00 pm to 12:00 am. As the slider moves, the part of the city you can still reach by MTC bus visibly shrinks. A headline number shows how much you have lost compared with 8 pm.

It also answers the question people bring to it: which bus gets me home, and when do I have to leave? Given where someone is and where home is, it names the last ride of the evening, the last one without a change, and what is left after that (D29).

The product is an honest picture of how the bus network dies at night. It plans one thing only, the way home tonight, from a scheduled timetable. It must never look like live information or a general journey planner.

## 2. Definitions (do not change without a DECISIONS entry)

- **Departure time T**: the moment the user leaves the pin. Slider range 20:00 to 24:00, 5-minute steps.
- **Service time**: seconds since midnight of the service day. Values above 86400 are valid (25:10:00 = 90600). Never wrap.
- **Reachable stop**: a stop with earliest arrival time A such that A - T <= MAX_TRAVEL.
- **MAX_TRAVEL**: default 90 min. User options 60, 90, 120.
- **Walk speed**: 4.5 km/h along an assumed 1.3x detour over straight-line distance (effective 3.46 km/h straight-line).
- **Access walk**: pin to boarding stop, max 10 min.
- **Egress walk**: alighting stop to any map point, max 10 min. The reachable area is the union of egress walk disks around reachable stops, each disk sized by the time left.
- **Transfer walk**: stop to stop, max 5 min (about 290 m straight-line).
- **Minimum transfer buffer**: 60 s when changing trips.
- **Mode A "Leave from here"** (MVP): forward earliest-arrival scan from the pin.
- **Mode B "Get me home"** (milestone M6): pin is home. Shows where you could be and still reach the pin by MAX_TRAVEL after leaving at T. Implemented by the same scan on time-reversed connections.

## 3. Data (see docs/DATA_AUDIT.md for measured facts)

- Source: https://github.com/ungalsoththu/ChennaiGTFS, file data/chennai-unified-gtfs.zip, also listed as Mobility Database feed mdb-3360.
- Use MTC bus only (agency_id 69, route_type 3). Exclude CMRL and Southern Railway rows in v1: the metro calendar ends 2021-12-31 and each suburban service is a single daily pattern.
- Pin the exact zip by SHA-256 in data/SOURCE.json. Pipeline refuses to run if the hash differs, unless run with --accept-new-hash.
- The feed is a scheduled timetable scraped from the MTC app, not real-time. UI must say "Scheduled timetable, collected April 2026 by a community project".
- Treat every string in the feed as hostile (the calendar contains a script-injection test string). See section 8.

## 4. Pipeline requirements (Python)

- P1. Download or read the pinned zip. Parse with pandas using dtype=str for ids.
- P2. Keep trips where service_id starts with "MTC" and the route is a bus. Keep only the stop_times of those trips.
- P3. Reject (and count in a report) any trip that has non-increasing times, fewer than 2 stops, or an unknown stop_id.
- P4. Flag, do not drop, hops faster than 80 km/h or slower than 3 km/h (straight-line distance over scheduled time). Write counts to build/quality.json. The one exception is a mid-trip visit that takes the bus far out of its way in an impossible time: the visit is skipped and the trip runs on (D11).
- P5. Build connections: one row per hop (trip, from_stop, to_stop, dep, arr), keeping only dep >= 20:00 (72000 s) and dep <= 26:00 (93600 s). Trips coded 00:00 to 02:00 are added at +24 h, because they run after midnight of the evening shown (D10). Sort by dep ascending.
- P6. Build footpaths: for each stop, neighbours within a 300 s walk, about 288 m straight-line (haversine, spatial index, no O(n^2) loop).
- P7. Write outputs to web/public/data/: stops.json, names.json (route and trip end names), connections.bin.gz, footpaths.bin.gz, trips.bin.gz, meta.json (feed hash, feed date, counts, attribution). Only stops with service in the window are included.
- P8. Stop ids in outputs are dense integers. Original ids are kept only as sanitised strings matching ^[A-Za-z0-9_.:-]{1,64}$. Stop names are stored as plain text and escaped by the UI.
- P9. Deterministic: same input gives byte-identical output.
- Size budget: all files under web/public/data total <= 3 MB gzipped.

Binary layout (little-endian): connections.bin = header (uint32 count) then five Uint32 arrays of length count in order dep, arr, from, to, trip. footpaths.bin = uint32 stopCount, uint32 edgeCount, then Uint32 offsets[stopCount+1], Uint32 targets[edgeCount], Uint16 seconds[edgeCount]. trips.bin = uint32 count, then Uint32 arrays route, origin, destination, indexing names.json. Each .bin is shipped gzipped (D14).

## 5. Reachability engine (TypeScript, runs in a Web Worker)

- E1. Connection Scan Algorithm (earliest arrival). One pass over connections sorted by departure time, starting at the first connection with dep >= T + access walk.
- E2. Initial arrivals: every stop within 10 min walk of the pin gets arrival = T + walk seconds. Find candidates with a spatial grid, not a full scan.
- E3. Trip reachability: a trip is "boarded" if its from-stop arrival + 60 s buffer <= connection dep (same-trip continuation needs no buffer).
- E4. After each earlier arrival by bus, relax footpaths (<= 5 min), even at a stop already reached sooner on foot. Walks never chain.
- E5. Early exit once a connection departs after T + MAX_TRAVEL.
- E6. Output per stop: earliest arrival or Infinity. No other state leaks between queries.
- E8. Rides home (rides.ts): for two points, every ride of the night worth taking, with the bus, stops and times of each leg. A ride is left out if another leaves no sooner, has no more buses and gets home no later, or has fewer buses and gets home at most 15 minutes later. At most 4 buses. Same walks and buffers as E2 to E4, except that the last walk always starts where a bus was left.
- E9. The last ride of the evening is the last one before a gap of more than an hour. Later rides are night buses. If rides are still coming within an hour of the end of the timetable, there is no known last ride, and the UI must not claim one.
- E10. Rescue: once the last ride has gone, a stop up to 5 km away, less than half the way home and beyond walking distance, that still has a direct bus home, allowing 5 minutes to find an auto and 15 km/h over 1.4 times the straight line.
- E7. Pure functions. No DOM access. Unit-testable in Node.
- Performance target (to be measured, not assumed): one query under 50 ms in a desktop browser, and the full slider sweep (49 steps) under 3 s.

## 6. UI requirements

- U1. Map: MapLibre GL JS, centred on Chennai. Basemap source must allow this use. Verify terms before launch and log in DECISIONS.md.
- U2. Click or drag sets the pin. The pin is never sent over the network. No analytics that record coordinates.
- U3. Slider 20:00 to 24:00 with play/pause button (full sweep in about 10 s). The chosen time is the largest thing on the screen.
- U4. Reachable area drawn as a raster overlay: for each reachable stop, a disk of radius = remaining egress walk (capped at 10 min), unioned. Colour by arrival time (single-hue pale ramp, colour-blind safe). Over it, the bus network is drawn as straight links between neighbouring stops, coloured by the last step at which both ends are in reach (D24). Links already lost are thin and grey.
- U5. Headline stat, updated live beneath the chosen time: "You can still reach P% of the area you could at 8 pm", with stops, area and the travel limit under it. Area comes from the raster, with the method stated in an info panel.
- U6. A small line chart of area vs departure time for the current pin. The slider is the chart: a dot runs along its baseline, with a vertical line up to the top at the chosen time.
- U7. Info panel: definitions from section 2, data provenance, licence/attribution, known limits (section 9).
- U8. Mobile-first layout. Works at 360 px width. Slider reachable with one thumb. On a phone the search floats over the map and a sheet slides up across it. From 860 px the panel is fixed to the right, full height, in exactly the colour of the water on the map, without a border or shadow (D25). A phone held sideways has a narrow panel on the right and the time over the map at the bottom left.
- U9. Accessibility: keyboard-operable slider, text alternative for the stat, no information by colour alone, prefers-reduced-motion disables autoplay.
- U10. Shareable URL of the map view: lat, lon, max-travel, and the time if someone chose one, in the hash, plus the mode when it is "Get home from". Nothing else.
- U11. If the pin is more than 800 m from any stop with service after 20:00, show "No bus service within walking distance at this time" instead of an empty map.
- U12. Search: the pin can be set by typing a stop or area, or from the device's location. Matching happens on the device. If nothing matches as typed, one wrong letter is forgiven in words of 5 to 8 letters and two in longer ones.
- U13. Places: a list of familiar areas, plus any the user adds, gives the arrival time, the last departure that still works, and the next one when there is a gap.
- U14. The slider opens at the present time in Chennai between 8 pm and midnight, at midnight until 5 am, and at 8 pm by day, unless a link gives a time. Until someone chooses a time it keeps up with the clock (D30).
- U15. Motion: changes blend instead of jumping, nothing plays by itself, and prefers-reduced-motion turns all of it off.
- U16. About: the info panel opens with what the map is for, the idea behind it and who made it, with links to the maker's public profiles. The known limits stay visible; the method opens on request.
- U17. Key: names each street colour by the last time to leave (Before 9 pm, By 10 pm, By 11 pm, After 11 pm, Past midnight), then Already gone, and the tint for ground within a 10 minute walk. It is on the map at the top left on wide screens, under the chart on phones, and hidden on a phone held sideways.
- U18. Views: Get home, Plan and Map, in a bar at the foot of a phone and in the panel on wide screens. Addresses: nothing or `#home` is Get home, `#plan` is Plan, `#map` or any link with a part of U10 is Map, which works as U1 to U17 say. `#from=lat,lon&to=lat,lon&at=HH:MM` is a shared ride, where `at` is when its first bus leaves and may pass 24:00. `#meet=lat,lon` is an invitation to a place. A link that cannot be read opens Get home. Changing the view or the screen adds a history entry and moves the focus to the new heading. Moving the slider does neither.
- U19. Get home: two places, then the last ride of the evening, how long until its bus leaves, and at most three ways home: the next ride, the last direct one and the last one. A ride opens as steps, with what to do about each change of 10 minutes or less, and is drawn on the map. The rides of a whole night are found once per pair of places and filtered by the clock. On the first screen a tap on the map also says where the rider is. The limit is 90 minutes, then 120 if nothing is found.
- U20. Leaving: a reminder is a calendar file with an alert, made on the device. When a ride the user chose is 10 minutes or less away, "Leave now" opens and counts down to the bus. "On the way" says where to get off. Both follow the timetable and say so.
- U21. Late: once no ride of the evening is left, the page offers E10's rescue, the next night bus, and the distance by road, in that order. It never shows a fare. After the last ride in the timetable, until 5 am, it says that there is none.
- U22. Plan: familiar places and any the user adds, by the last time each still works for getting home, from the sweep. One place shows its last ride home. Friends can be sent a link to the place, which never holds a home.
- U23. The words "last bus" are never used when E9 knows of no last ride.

## 7. Acceptance criteria (all must pass; a fail blocks the milestone)

- A1. Pipeline runs from a clean checkout with one command (`make data`) and reproduces identical output hashes on two runs.
- A2. build/quality.json lists every rejected trip and flagged hop count. Totals reconcile with input counts.
- A3. Differential test: for 25 fixed random pins, CSA earliest arrivals equal an independent reference (time-expanded Dijkstra in Python over the same connections) for every stop. Zero mismatches.
- A4. Property test: for a fixed pin, earliest arrival at any stop is non-decreasing in T across the slider. Zero violations.
- A5. Toy-feed golden tests (hand-built GTFS in tests/fixtures/toy) cover: direct ride, transfer with buffer, missed transfer, after-midnight trip (25:xx), footpath transfer, unreachable stop.
- A6. Reachable stop count for a pin in central Chennai is strictly lower at 23:30 than at 20:00 (do not hard-code expected values from this spec).
- A7. Lighthouse performance >= 85 and accessibility >= 95 on the deployed page (mobile profile).
- A8. A feed string such as `<script>alert(1)</script>` placed in a stop name or id in a test fixture renders as inert text and executes nothing (Playwright test).
- A9. Manual spot check (human step, see docs/SPOTCHECK.md): at least 10 late departures from 3 terminals match the live MTC app or timetable board.
- A10. No network request carries the pin coordinates (Playwright test inspects requests).

## 8. Security and privacy

- Escape or textContent all feed-derived text. No innerHTML with feed data. Strict Content-Security-Policy (no inline script, no eval).
- Validate ids with the regex in P8 at build time; fail the build if any id fails after sanitising.
- Static hosting only. No server, no cookies, no accounts.
- Home is the only thing saved on the device (localStorage), and only once the user sets it. They can change or forget it. Where they are, the ride they chose and the places they add are kept in memory and are gone when the page closes. History entries hold the name of a screen and nothing else.
- Home never enters the address bar by itself. It is in a link only when someone shares a ride with "Add a link" ticked. While the map's pin is at home the address stays `#map`.
- Location is asked for only when its button is pressed, or used without asking if the browser already allows it.
- The calendar file holds stops, routes and times but no coordinates, because calendars are often synced. "Directions" opens Google Maps with the bus stop as the destination and nothing about the user.
- Dependencies pinned by lockfile. No postinstall scripts from unknown packages.

## 9. Known limits (must appear in the UI info panel)

- Scheduled times, not live. Real buses run late, skip trips or break down.
- Feed collected April 2026; MTC may have changed timetables since.
- Only one weekday/weekend pattern exists in the feed, so the tool cannot show Sunday vs Monday differences.
- Walking uses straight-line distance times 1.3, not the street network. Barriers such as rivers, rail lines and compounds are ignored.
- The feed has no road shapes, so the tool draws straight links between stops, not the line of the road, and does not name routes on them.
- Metro and suburban rail are excluded in v1.
- Stops far from Chennai city may have lower coordinate accuracy (59 stops used by MTC trips lie outside a rough 12.6-13.5 N, 79.9-80.6 E box; they were checked and kept, D12).

## 10. Out of scope for v1

Live bus tracking, fares, journeys other than the way home, accounts, notifications, metro/rail layer, street-network walking, native apps.

## 11. Licence and attribution

- Feed compilation is declared ODbL/PDDL by its maintainers, while the repository sidebar shows MIT. The discrepancy is recorded in docs/DECISIONS.md. Attribute both the maintainers ("UngalSoththu / ChennaiGTFS") and the original source (MTC) in the UI and README.
- The derived data files are a derivative database: publish them under ODbL with attribution. Re-check before launch.
- Our code: MIT.
