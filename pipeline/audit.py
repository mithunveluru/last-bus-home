"""Measure the feed for docs/DATA_AUDIT.md: python -m pipeline.audit"""

import argparse
import json
import sys
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from pipeline.gtfs import BUS_ROUTE_TYPE, DAY_S, ID_PATTERN, Feed, read_feed
from pipeline.source import RAW_ZIP, ROOT, SOURCE_FILE, ensure_feed
from pipeline.timetable import FAST_KMH, SLOW_KMH, make_hops, misplaced_visits, validate

CITY_BOX = {"south": 12.6, "north": 13.5, "west": 79.9, "east": 80.6}
NIGHT_START_S = 22 * 3600


def percentiles(values: np.ndarray, points: list[float]) -> dict[str, float]:
    return {str(p): round(float(np.percentile(values, p)), 1) for p in points}


def by_hour(seconds: np.ndarray, first: int, last: int) -> dict[str, int]:
    counts = np.bincount(seconds // 3600, minlength=last + 1)
    return {str(hour): int(counts[hour]) for hour in range(first, last + 1)}


def references(feed: Feed) -> dict[str, int]:
    return {
        "stopTimesWithUnknownTrip": int((~feed.stop_times.trip_id.isin(feed.trips.trip_id)).sum()),
        "stopTimesWithUnknownStop": int((~feed.stop_times.stop_id.isin(feed.stops.stop_id)).sum()),
        "tripsWithUnknownRoute": int((~feed.trips.route_id.isin(feed.routes.route_id)).sum()),
        "tripsWithUnknownService": int(
            (~feed.trips.service_id.isin(feed.calendar.service_id)).sum()
        ),
        "routesWithUnknownAgency": int((~feed.routes.agency_id.isin(feed.agency.agency_id)).sum()),
    }


def audit(feed: Feed) -> dict[str, Any]:
    data = validate(feed)
    visits, stops = data.visits, data.stops
    hops = make_hops(visits, stops)
    misplaced = misplaced_visits(visits, stops)
    used = np.unique(visits.stop)
    lat, lon = stops.lat.to_numpy()[used], stops.lon.to_numpy()[used]
    outside = (
        (lat < CITY_BOX["south"])
        | (lat > CITY_BOX["north"])
        | (lon < CITY_BOX["west"])
        | (lon > CITY_BOX["east"])
    )

    first_row = np.flatnonzero(np.diff(visits.trip, prepend=-1))
    last_row = np.append(first_row[1:], len(visits.trip)) - 1
    start, end = visits.dep[first_row], visits.arr[last_row]
    minutes = (end - start) / 60
    per_trip = pd.Series(hops.metres).groupby(hops.trip).sum().to_numpy()
    routes = data.trips.route_id.to_numpy()[visits.trip]
    hour = visits.dep // 3600
    evening = visits.dep >= 20 * 3600
    prefix = feed.stop_times.trip_id.cat.categories.str.split("-").str[0]
    by_system = pd.Series(prefix[feed.stop_times.trip_id.cat.codes]).value_counts()
    night_routes = data.trips.loc[visits.trip[first_row]].route_id[start >= NIGHT_START_S]
    fast, slow = hops.kmh > FAST_KMH, hops.kmh < SLOW_KMH

    def distinct_pairs(mask: np.ndarray) -> int:
        return len(np.unique(np.stack([hops.origin[mask], hops.target[mask]]), axis=1).T)

    return {
        "agencies": sorted(feed.agency.agency_id),
        "timezones": sorted(set(feed.agency.agency_timezone)),
        "routes": {
            "all": len(feed.routes),
            "bus": int((feed.routes.route_type == BUS_ROUTE_TYPE).sum()),
        },
        "trips": data.report["input"] | {"byService": data.report["accepted"]["tripsByService"]},
        "stopTimesBySystem": {str(key): int(count) for key, count in sorted(by_system.items())},
        "references": references(feed),
        "rejected": data.report["rejected"]["byReason"],
        "duplicateTimedTrips": data.report["duplicateTimedTrips"],
        "unusableServiceIds": [
            key for key in feed.calendar.service_id if not ID_PATTERN.match(key)
        ],
        "stops": {
            "all": len(feed.stops),
            "used": len(used),
            "outsideCityBox": int(outside.sum()),
            "latRange": [float(lat.min()), float(lat.max())],
            "lonRange": [float(lon.min()), float(lon.max())],
        },
        "stopsPerTrip": {
            "mean": round(float(np.mean(last_row - first_row + 1)), 1),
            "median": float(np.median(last_row - first_row + 1)),
            "max": int(np.max(last_row - first_row + 1)),
        },
        "tripMinutes": {"median": float(np.median(minutes)), "max": float(minutes.max())},
        "hops": {
            "total": len(hops),
            "kmhPercentiles": percentiles(hops.kmh, [1, 5, 50, 95, 99, 99.9]),
            "fast": int(fast.sum()),
            "fastStopPairs": distinct_pairs(fast),
            "slow": int(slow.sum()),
            "slowStopPairs": distinct_pairs(slow),
        },
        "tripKmhPercentiles": percentiles(per_trip / minutes * 0.06, [5, 25, 50, 75, 95]),
        "misplacedVisits": {
            "total": int(misplaced.sum()),
            "stops": sorted(set(stops.stop_name.to_numpy()[visits.stop[misplaced]])),
        },
        "tripsByStartHour": by_hour(start, 0, 24),
        "stopTimesByHour": by_hour(visits.dep, 0, 25),
        "coverageByHour": {
            str(h): {
                "stops": len(np.unique(visits.stop[hour == h])),
                "routes": len(np.unique(routes[hour == h].astype(str))),
            }
            for h in range(20, 25)
        },
        "stopTimesFrom20": int(evening.sum()),
        "afterMidnight": {
            "stopTimesCodedPast24": int((visits.dep >= DAY_S).sum()),
            "tripsStartingBefore02": int((start < 2 * 3600).sum()),
            "stopTimesBefore02": int((visits.dep < 2 * 3600).sum()),
            "tripsStartingFrom22": int((start >= NIGHT_START_S).sum()),
            "routesStartingFrom22": int(night_routes.nunique()),
        },
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Measure the pinned feed.")
    parser.add_argument("--out", type=Path, default=ROOT / "build" / "audit.json")
    options = parser.parse_args(argv)
    ensure_feed(RAW_ZIP, SOURCE_FILE)
    text = json.dumps(audit(read_feed(RAW_ZIP)), indent=2, ensure_ascii=False)
    options.out.parent.mkdir(parents=True, exist_ok=True)
    options.out.write_text(text + "\n", encoding="utf-8")
    print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
