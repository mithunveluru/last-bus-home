# DECISIONS

Append new decisions at the bottom. Format: ID, date, decision, reason, what would change it.

## D1. Static client-side app, no backend
Reason: the 8 pm onward timetable is small (about 156 thousand stop-time events), CSA is fast, and a pin should never leave the device. Free static hosting. Change if: timetable window grows past a few MB, or street-network walking needs server routing.

## D2. Connection Scan Algorithm, not RAPTOR, not OpenTripPlanner/R5
Reason: earliest-arrival reachability needs one simple pass over sorted connections; easy to test against a reference; runs in a Worker. RAPTOR or R5 add complexity and a server without helping a reachability picture. Change if: we add multi-criteria (fewer transfers, fares).

## D3. MTC bus only in v1
Reason: CMRL calendar ends 2021-12-31; SRR is one daily pattern per service. Mixing them would overstate certainty. Change if: a current CMRL or suburban timetable with real dates appears.

## D4. Headline mode is "Leave from here" (forward); "Get me home" (reverse) is M6
Reason: forward scan is the simplest correct core and delivers the shrinking-map effect. Reverse mode is closer to the name "last bus home" and reuses the engine on time-reversed data. Change if: user testing shows the reverse mode is the only one people understand.

## D5. Walking is straight-line x 1.3 at 4.5 km/h
Reason: no street graph in v1. State the limit in the UI. Change if: OSM extract added (stretch).

## D6. Time window 20:00 to 26:00 service time in the shipped data
Reason: slider is 20:00 to 24:00, and trips run past midnight with times above 24:00. Change if: slider range is extended earlier (rebuild with an earlier start; data grows).

## D7. Tool stack: Python pipeline, TypeScript web, MapLibre GL JS, Vite
Reason: matches the data work in Python and keeps the app static. Basemap source is open: verify terms (candidates: OpenFreeMap, self-hosted Protomaps PMTiles). Do not use the public OSM tile servers for production traffic.

## D8. Licence handling
Reason: upstream states ODbL/PDDL but its repo sidebar says MIT; MTC is the original source. We attribute both and publish derived data under ODbL. Revisit before launch. See D17.

## D9. Flag, do not drop, suspicious hops
Reason: dropping hops silently would create false gaps in the reachable area. Count and report them. Revisit after M1 inspection.

## D10. Trips coded 00:00 to 02:00 are added to the evening at +24 h (2026-12-23)
The feed codes most buses after midnight as 00:xx on a new service day: 4,574 stop times before 02:00, against 1,904 coded past 24:00, with no overlap between the two sets. A window of 20:00 to 26:00 on one service day would drop them and make the network look dead after midnight. The timetable is the same every day, so the next day's early trips are the ones that run. No time is wrapped. MTC-HSC trips do not run on Sundays, so a Saturday night is slightly overstated. Change if: the feed gains real weekday patterns.

## D11. Skip mid-trip visits a bus could not have made (2026-12-23)
Refines D9. Some trips, mostly on 77-series routes, list "Thomas Munro Statue" (MTC-5677) between stops about 9 km away, so riders would jump across the city in a few minutes. Other routes use the same stop with sensible times, so the likely fault is a wrong stop id on those trips, not a wrong position. A mid-trip visit is skipped when it adds more than 5 km compared with going straight on, and the two hops together exceed 50 km/h in a straight line after allowing 60 s for times rounded to the minute. The trip itself continues. If neighbouring visits both look wrong, only the larger detour is skipped. On the pinned feed the rule touches this stop and one afternoon visit to Manamathi Koot Road that is listed out of order. A test checks that no other stop is affected, and build/quality.json has the count. A first version looked at each hop alone and missed an evening trip that overstated reach by up to 29% for nearby pins. All other fast and slow hops are flagged and kept. Change if: upstream fixes the trips.

## D12. Keep the 59 stops outside the city box (2026-12-23)
They form continuous route ends at places such as Walajabad, Uthukkottai, Perambakkam and Sunguvarchatram, which MTC trips serve. None is a stray point. The map limits how far you can pan instead.

## D13. meta.json carries the feed date, not a build date (2026-12-23)
A wall-clock date would break byte-identical output (P9).

## D14. Binary files are shipped gzipped (2026-12-23)
Many static hosts do not compress unknown binary types. Shipping .gz cuts the timetable from about 3 MB to under 1 MB. The browser unpacks it with DecompressionStream and copes with hosts that already unpacked it.

## D15. Boarding rules made exact (2026-12-23)
The 60 s buffer applies to every boarding, including the first, as E3 is written. In "Get me home" the same rule holds in real time, so the reversed scan applies the buffer on alighting. The transfer limit is 300 s, which is 288 m rather than the rounded 290 m.

## D16. Smaller product choices (2026-12-23)
The percentage compares area, not stops, because area is what the map shows. The raster uses 100 m cells: against a 25 m grid the area is within 0.3% above 2 km2, and about 1% off on the smallest areas. Playback never starts by itself, for anyone. "Get me home" adds mode=home to the shared link. A list of last buses near the pin was added. It ends where the timetable does, at about 02:00, and says that some routes run on. It needs route and trip end names in the data. Browser tests live in web/e2e beside the package they need.

## D17. Licence position (2026-12-23)
What upstream publishes at the pinned commit: the README says the compiled data is under "ODbL / PDDL", which are two different licences with different duties. The LICENSE file is MIT and speaks only of software. MTC, whose app was the source, has published no licence that we found. So the terms for the timetable are not settled. This repository therefore contains neither the feed nor files derived from it; the build downloads the feed from upstream. Hosting the site does distribute derived data, so attribute the source, treat the derived files as ODbL, and ask the maintainers before a public launch. The MIT licence here covers our source code only.

## D18. Basemap: OpenFreeMap (2026-12-23)
Its terms (last updated 2026-12-19, read 2026-12-23) allow use in websites, free and without a key, with no availability promise. Attribution to OpenFreeMap, OpenMapTiles and OpenStreetMap is shown on the map. The style is our own. The tile host can see which area is viewed, though not the pin. Tests use a stub and never call the service. Change if: traffic or uptime needs justify hosting Protomaps tiles.

## D19. Dependencies (2026-12-23)
Runtime: maplibre-gl (BSD-3-Clause) for the map; @fontsource-variable/anek-latin (OFL-1.1) so that no font host sees visitors. Build and test: vite, vitest, eslint, typescript-eslint, @eslint/js, @types/node (MIT); typescript, @playwright/test (Apache-2.0); @axe-core/playwright (MPL-2.0) for accessibility checks. Pipeline: numpy, pandas (BSD-3-Clause); pytest, ruff (MIT). Lighthouse (Apache-2.0) is fetched only when `make lighthouse` runs.

## D20. Interface redesign around places (2026-12-24)
The first interface led with a percentage on a dark map, which did not answer what a person out late wants to know. The page now asks where you are, then says which familiar areas you can still get to, when you would arrive and the last departure that works. Last departures come from the same 49-step sweep as the chart, so they are exact to 5 minutes. An area means any stop within 450 m of a marker stop; the list of areas is ours and is matched to stops by name. The basemap is pale so that reach is the only strong colour: teal for reach, a faint grey for ground lost since 8 pm. Drawn edges are smoothed; measured area is unchanged. Stop names are tidied for display only.

## D21. One panel, one gesture, continuous motion (2026-12-24)
The page is now a full map with one panel: where you are, the evening, and a list of places. Bus lists and the travel limit are folded away. The chart is the slider: a moon is dragged along the line of area against time. The real range input lies over it unseen, so keyboards and screen readers work as before. The map is drawn from separate answers every 5 minutes, and the page blends between neighbours. A blend is a picture in transit, never an extra result: figures, places and the line's points come only from computed steps. If frames take longer than 42 ms on average, the map stops blending so that the controls stay quick. No animation library was added.

## D22. Hosting on Cloudflare (2026-12-24)
The site is static files on Cloudflare's free plan, set up in wrangler.jsonc. Ruff and pytest settings live in ruff.toml and pytest.ini because Cloudflare tries to install any repository with a pyproject.toml as a Python package, and this one is not a package.

## D23. A night skyline, an About page and a lighter start (2026-12-24)
- The evening card shows Chennai at night: lighthouse, temple tower, Central station. It is our own drawing in one SVG file, it moves only when the time moves, and it is hidden from screen readers.
- The info panel now says what the map is for and who made it. Known limits stay in view and the method is behind a heading.
- The search index is built on the first search instead of at start, and thousands separators no longer load the browser's number formatter. Together they had been holding up the first second on slow phones.

## D24. Draw the network, coloured by the last time to leave (2026-12-24)
The map now draws straight links between neighbouring stops, which v1 avoided because the feed has no road shapes. Shown as a diagram, with the limit stated in the info panel, they make the end of the evening visible at a glance, which an area alone does not. Stops within a 250 m square share a point, hops over 3.2 km are left out, and the lines fade above zoom 13, where straight lines would visibly leave the road. A link counts as in reach when both its ends are, which does not prove that one bus serves it at that minute. Lines are grouped into one map feature per slider step, so moving the slider changes at most 49 feature states. The walking area stays as a pale tint, because the percentage measures it. Ground lost since 8 pm is no longer shaded: grey lines show it. Change if: the feed gains road shapes.

## D25. The Bay design (2026-12-24)
Chennai ends at the sea, so the sea now holds the controls. The panel is on the right in exactly the colour of the water on the map, with no border, shadow or rounded corner, and the coastline becomes the edge of the interface. Ink on pale surfaces does most of the work. One dark pink marks the pin, the chosen time, the selected tab, a place about to close and streets that run past midnight. This replaces the look described in D20, D21 and D23: teal, white rounded panel and round ticks. Routing, figures, wording, links, search and privacy are unchanged. Colours and other shared values are at the top of `web/src/ui/app.css`. The water colour and the street colours are repeated in `web/src/ui/style.ts`, because the map cannot read CSS, and browser tests fail if the two differ.

## D26. Hanken Grotesk replaces Anek Latin (2026-12-24)
@fontsource-variable/hanken-grotesk (OFL-1.1) replaces @fontsource-variable/anek-latin from D19. It is self-hosted for the same reason: no font host sees visitors. Its smallest file is under the size at which the build tool inlines files as data: URLs, which our security policy blocks, so font files are now never inlined. The policy itself is unchanged.

## D27. No skyline, and the dot leaves the curve (2026-12-24)
This reverses the first point of D23. The night sky, the skyline and the moon are gone, because the page has one picture and it is the map. The slider's dot runs along the baseline of the chart instead of riding on the line, with a vertical line up to the top. The baseline now stands for no reach at all.

## D28. Smaller choices in the Bay design (2026-12-24)
- Samples in the key sit on small chips of land colour. On a phone the key is on the sea, where the palest street colour and the grey would almost vanish.
- The key's square for the walking tint is the middle of the ramp in `engine/colour.ts`. It is the one colour in the CSS that is not a shared value.
- The chart keeps room for a two-line answer, so it does not jump while the evening plays. A one-line answer leaves a small gap.
- The line under the selected tab is placed with CSS anchor positioning. Browsers without it still show the line, but it does not slide.
- Error messages are bold ink, not red, because the dark pink is the only accent.
- In the phone search card the field's focus outline is drawn inside the field, so it does not cross the tabs.
- The walking tint still lies over the sea near the shore, as the measured area does. The coast is drawn above the tint so that the edge stays clear.
- The coast was checked with real map tiles from the widest zoom to street level. No tile seams showed, so the ink line stays.

## D29. Name the bus home (2026-12-24)
v1 refused to be a journey planner, so it said "leave by 11:15 pm" without saying which bus. That is not something a person can act on at night. The app now finds rides between two points, the pin and home, and shows the buses, stops and changes. It still plans nothing else, and every ride says that it is scheduled, not live. A ride with fewer changes wins unless the other is more than 15 minutes sooner, because a missed change late at night costs far more than the wait. "Last" means the last before a gap of over an hour: from T. Nagar to Velachery that is 11:20 pm, although one more bus runs at 1:25 am, which is listed as a night bus. Change if: spot checks show the changes it proposes are not makeable.

## D30. The page keeps up with the clock (2026-12-24)
After midnight the page used to open at 8 pm, and "Leave now" stayed at the time the page was opened. Until 5 am it is now still tonight, and the time follows the clock until someone chooses one. The link holds a time only if it was chosen, because a saved one reopened the page in the past.

## D31. A rescue by auto (2026-12-24)
When the last bus has gone, a stop a short auto ride away often still has a direct bus home. The app offers the best one. Auto speed and waiting time are estimates, so the page gives the distance and never a fare. Change if: the estimate proves too tight.

## D32. Three views, and the front page is the question (2026-12-24)
The page now opens on "When is your last bus home?" instead of the map. The map is one of three views and keeps its links: any address with one of its old parts opens it. The two choices above it are now "Reach from here" and "Get home from", so that they do not share a name with the new view. There is no router library, because the browser's history does everything needed. What is on a screen stays in memory, and history holds only the screen's name, so that no place is written there.

## D33. Home stays out of the address (2026-12-24)
With home saved, the map opens on "Get home from" with the pin at home. Its link would then hold the user's home, so the address stays `#map` until they move the pin or open a link. The other choices on the map do not enter the address either while the pin is at home. That is the price of never showing someone's home in a screenshot or a browser history.

## D34. What a ride says (2026-12-24)
- The big time and the countdown are for the bus, because that is what the timetable and the sign at the stop say. Setting off is a step of its own, 5 minutes earlier than it needs to be.
- Times after midnight always say am, also where the design left it out: "Home 12:05" could be read as noon.
- The last direct bus goes unnamed when it may not be the last, that is within an hour of the end of the timetable.
- Before 8 pm there is no "next" ride, because the timetable here starts at 8 pm. The countdown starts at 6 pm.
- Privacy wording says "this device", because the page is used on computers too.

## D35. Catching and missing a bus (2026-12-24)
- "Leave now" opens by itself only for a ride the user opened or set a reminder for, never for one from a shared link. Once closed it stays closed for that ride, and a bar leads back to it.
- Until a bus is a minute late it is not called missed. If the rescue is needed while the last bus is still on its way, because the walk to it is too long, the page says that it is too late for it, not that it has gone.
- "I missed it" puts that ride and all before it aside.
- A rescue plan stays as it was until its bus has gone. The new one starts from where the user first was, as the timetable cannot know better, so it also names the next bus from the stop they may already be waiting at.
- A shared rescue link starts at the stop, not where the sender is.

## D36. How late can I stay? (2026-12-24)
The list uses the sweep behind the map, exact to 5 minutes, instead of a search for rides from every place. That keeps it quick, and leaves the number of changes to the screen of one place. The two can differ by a few minutes: the list counts any stop within 450 m of the place, while a ride starts from its centre. The list also counts night buses, as the sweep does, so the screen of one place names the first of them after the last ride of the evening. On a phone the map is one tap away. On a wide screen it is beside the list, with the slider under it.

## D37. One map, one more source (2026-12-24)
The way home is drawn on the same map from a single extra source: the first bus in the dark blue of streets after 11 pm, later ones in the dark pink, walks and auto rides dotted. The reach, its colours and its stops step back while it shows. The map remembers where the user had left it. Names on it use the font the basemap already loads. The screen is painted before the map is redrawn, because drawing the map is the slow part. A screen fades in from 60 percent and not from nothing: with the map busy in a software renderer the fade was held at its first frame for over 2 seconds, which left an empty panel. On a phone the map credit covers the start of the ride, so outside the Map view it folds up to its button after 5 seconds, as OpenStreetMap's attribution guidelines allow.

## D38. Smaller repairs after a walk through every screen (2026-12-29)
- Search puts familiar areas before any stop that only starts the same way: "nagar" gave Nagara Thottam before T. Nagar.
- "Leave now" names the next night bus, if there is one, instead of saying that there is no later bus.
- When an auto ride or a walk to the first stop runs mostly east to west, the names of its two ends go on the outside, because they covered the line.
- The map moves when a pin chosen by search would be cut off at its edge, not only when its point is outside.
- Travelling to a route stops, and the map jumps there, when frames are more than 80 ms apart on average. D21 did the same for blending. The animation was most of the drawing on a slow renderer and held up the answer.
- The browser tests use two browsers at a time instead of three. Each draws the map in software on several cores, and with three, two tests ran out of time.

## D39. Choosing a place on a phone (2026-12-29)
- A search box empties when it is entered and shows the old name as its hint. The name used to be selected instead, but an iPhone drops the selection after the tap and leaves the cursor inside the name, so "adyar" became "Chennai Cenadyartral" and nothing was found. Leaving the box without choosing brings the name back.
- On the first screen a tap on the map sets where the rider is. It used to do nothing, although the map takes up a third of the screen. The map behind an answer still ignores taps, so that a stray one does not change the trip.
- "Use my location" says that it is looking, because a phone can take up to 10 seconds.
- Autocorrect is off in the boxes for places. It does not know the names of areas.

## D40. A list that stays put (2026-12-29)
Losing the focus no longer closes a list of places. A phone takes the focus away when its keyboard closes, so the list and the typed words vanished before anything could be tapped, or in the middle of a tap. The list now closes when a place is chosen, when something else is tapped or focused, or on Escape. While a finger is on it, it is not drawn again: a keyboard may hand over its last word at that moment, and the tap would land on an entry that is gone.
