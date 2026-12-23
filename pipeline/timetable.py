"""Turn validated stop times into connections, trips and footpaths."""

from collections import Counter, defaultdict
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd

from pipeline.gtfs import (
    DAY_S,
    Feed,
    FeedError,
    bus_trips,
    haversine_m,
    map_unique,
    numeric_stops,
    parse_sequence,
    parse_time,
)

WINDOW_START_S = 20 * 3600
WINDOW_END_S = 26 * 3600
FAST_KMH = 80.0
SLOW_KMH = 3.0
# Times in the feed are whole minutes, so a hop may really take up to a minute longer.
TIME_ROUNDING_S = 60
IMPOSSIBLE_KMH = 50.0
MAX_DETOUR_M = 5_000.0
WALK_M_PER_S = 4.5 / 3.6 / 1.3
MAX_TRANSFER_WALK_S = 300
MAX_TRANSFER_WALK_M = MAX_TRANSFER_WALK_S * WALK_M_PER_S

# Reasons are checked in this order and a trip is counted under the first that applies.
REJECT_REASONS = [
    "unknown_service",
    "malformed_time",
    "bad_stop_sequence",
    "unknown_stop",
    "invalid_stop_position",
    "non_increasing_times",
    "too_few_stops",
]


@dataclass
class Visits:
    """Stop visits of accepted trips, in trip then sequence order."""

    trip: np.ndarray
    stop: np.ndarray
    arr: np.ndarray
    dep: np.ndarray


@dataclass
class Validated:
    trips: pd.DataFrame
    stops: pd.DataFrame
    visits: Visits
    report: dict[str, Any] = field(default_factory=dict)


def validate(feed: Feed) -> Validated:
    trips = bus_trips(feed).sort_values("trip_id", kind="stable").reset_index(drop=True)
    stops = numeric_stops(feed.stops).sort_values("stop_id", kind="stable").reset_index(drop=True)
    if trips.empty:
        raise FeedError("no MTC bus trips in the feed")

    trip_lookup = pd.Series(trips.index.to_numpy(), index=trips.trip_id)
    stop_lookup = pd.Series(stops.index.to_numpy(), index=stops.stop_id)
    raw = feed.stop_times
    in_scope = raw.trip_id.isin(set(trips.trip_id))
    raw = raw[in_scope]

    rows = pd.DataFrame(
        {
            "trip": map_unique(raw.trip_id, lambda key: trip_lookup.get(key, -1)),
            "stop": map_unique(raw.stop_id, lambda key: stop_lookup.get(key, -1)),
            "arr": map_unique(raw.arrival_time, parse_time),
            "dep": map_unique(raw.departure_time, parse_time),
            "seq": map_unique(raw.stop_sequence, parse_sequence),
        }
    ).sort_values(["trip", "seq"], kind="stable")

    trip = rows.trip.to_numpy()
    same_trip = trip[1:] == trip[:-1]
    position_ok = np.append(stops.lat.notna().to_numpy(), True)
    known = set(feed.calendar.service_id)

    def trips_where(mask: np.ndarray) -> np.ndarray:
        return np.bincount(trip[mask], minlength=len(trips)) > 0

    def trips_where_pair(mask: np.ndarray) -> np.ndarray:
        return np.bincount(trip[1:][mask & same_trip], minlength=len(trips)) > 0

    arr, dep, seq = (rows[name].to_numpy() for name in ("arr", "dep", "seq"))
    found = {
        "unknown_service": ~trips.service_id.isin(known).to_numpy(),
        "malformed_time": trips_where((arr < 0) | (dep < 0)),
        "bad_stop_sequence": trips_where(seq < 0) | trips_where_pair(seq[1:] == seq[:-1]),
        "unknown_stop": trips_where(rows.stop.to_numpy() < 0),
        "invalid_stop_position": trips_where(~position_ok[rows.stop.to_numpy()]),
        "non_increasing_times": trips_where(dep < arr) | trips_where_pair(arr[1:] <= dep[:-1]),
        "too_few_stops": np.bincount(trip, minlength=len(trips)) < 2,
    }
    rejected: list[dict[str, str]] = []
    keep = np.ones(len(trips), dtype=bool)
    counts: dict[str, int] = {}
    for reason in REJECT_REASONS:
        hit = found[reason] & keep
        counts[reason] = int(hit.sum())
        rejected += [{"trip": key, "reason": reason} for key in trips.trip_id[hit]]
        keep &= ~hit

    rows = rows[keep[trip]]
    visits = Visits(*(rows[name].to_numpy() for name in ("trip", "stop", "arr", "dep")))
    signature = pd.DataFrame({"trip": visits.trip, "stop": visits.stop, "dep": visits.dep})
    hashes = pd.util.hash_pandas_object(signature[["stop", "dep"]], index=False)
    fingerprint = hashes.groupby(signature.trip).agg(tuple)

    report = {
        "input": {
            "tripsAllAgencies": len(feed.trips),
            "tripsExcludedNotMtcBus": len(feed.trips) - len(trips),
            "tripsMtcBus": len(trips),
            "stopTimesAllAgencies": len(feed.stop_times),
            "stopTimesMtcBus": len(raw),
        },
        "rejected": {"total": len(rejected), "byReason": counts, "trips": rejected},
        "accepted": {
            "trips": int(keep.sum()),
            "stopTimes": len(rows),
            "tripsByService": dict(sorted(Counter(trips.service_id[keep]).items())),
        },
        "duplicateTimedTrips": int(fingerprint.duplicated().sum()),
    }
    return Validated(trips, stops, visits, report)


@dataclass
class Hops:
    trip: np.ndarray
    origin: np.ndarray
    target: np.ndarray
    dep: np.ndarray
    arr: np.ndarray
    metres: np.ndarray

    def __len__(self) -> int:
        return len(self.trip)

    @property
    def kmh(self) -> np.ndarray:
        return self.metres / (self.arr - self.dep) * 3.6


def make_hops(visits: Visits, stops: pd.DataFrame) -> Hops:
    pair = visits.trip[1:] == visits.trip[:-1]
    origin, target = visits.stop[:-1][pair], visits.stop[1:][pair]
    lat, lon = stops.lat.to_numpy(), stops.lon.to_numpy()
    return Hops(
        trip=visits.trip[1:][pair],
        origin=origin,
        target=target,
        dep=visits.dep[:-1][pair],
        arr=visits.arr[1:][pair],
        metres=haversine_m(lat[origin], lon[origin], lat[target], lon[target]),
    )


def misplaced_visits(visits: Visits, stops: pd.DataFrame) -> np.ndarray:
    """Mid-trip visits that send a bus far out of its way faster than it could travel.

    The stop recorded there cannot be where the bus called. Keeping it would teleport riders
    across the city, so the visit is skipped and the trip carries on. Fast hops along a direct
    line are left alone, because an express run on a bypass looks like that too.
    """
    lat, lon = stops.lat.to_numpy()[visits.stop], stops.lon.to_numpy()[visits.stop]
    misplaced = np.zeros(len(visits.trip), dtype=bool)
    detour = np.zeros(len(visits.trip))
    middle = np.flatnonzero(visits.trip[2:] == visits.trip[:-2]) + 1

    def metres(a: np.ndarray, b: np.ndarray) -> np.ndarray:
        return haversine_m(lat[a], lon[a], lat[b], lon[b])

    via = metres(middle - 1, middle) + metres(middle, middle + 1)
    detour[middle] = via - metres(middle - 1, middle + 1)
    longest = visits.arr[middle + 1] - visits.dep[middle - 1] + TIME_ROUNDING_S
    # The stop next to a misplaced one can look wrong as well, so only the worst is skipped.
    worst = np.maximum(detour[middle - 1], detour[middle + 1]) <= detour[middle]
    too_fast = via / longest * 3.6 > IMPOSSIBLE_KMH
    misplaced[middle] = worst & too_fast & (detour[middle] > MAX_DETOUR_M)
    return misplaced


def drop_visits(visits: Visits, drop: np.ndarray) -> Visits:
    keep = ~drop
    return Visits(visits.trip[keep], visits.stop[keep], visits.arr[keep], visits.dep[keep])


def evening_connections(hops: Hops) -> Hops:
    """Hops departing 20:00 to 26:00, sorted by departure.

    Trips timed 00:xx belong to the start of a service day. The timetable repeats daily, so
    the next day's copies are what actually runs after midnight and they are added at +24 h.
    """
    parts = []
    trip_count = int(hops.trip.max()) + 1 if len(hops) else 0
    for day in (0, 1):
        shift = day * DAY_S
        inside = (hops.dep + shift >= WINDOW_START_S) & (hops.dep + shift <= WINDOW_END_S)
        parts.append(
            np.stack(
                [
                    hops.dep[inside] + shift,
                    hops.arr[inside] + shift,
                    hops.trip[inside] + day * trip_count,
                    hops.origin[inside],
                    hops.target[inside],
                    hops.metres[inside].astype(np.int64),
                ]
            )
        )
    dep, arr, trip, origin, target, metres = np.concatenate(parts, axis=1)
    order = np.lexsort((target, origin, trip, arr, dep))
    return Hops(trip[order], origin[order], target[order], dep[order], arr[order], metres[order])


def footpaths(lat: np.ndarray, lon: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Walks of at most five minutes, as CSR offsets, targets and seconds."""
    metres_per_degree = 111_000.0
    cell_lat = MAX_TRANSFER_WALK_M / metres_per_degree
    cell_lon = cell_lat / np.cos(np.radians(np.abs(lat).max() + 1)) if len(lat) else 1.0
    cells: dict[tuple[int, int], list[int]] = defaultdict(list)
    rows = np.floor(lat / cell_lat).astype(int)
    columns = np.floor(lon / cell_lon).astype(int)
    for index, key in enumerate(zip(rows.tolist(), columns.tolist(), strict=True)):
        cells[key].append(index)

    offsets = [0]
    targets: list[int] = []
    seconds: list[int] = []
    for index in range(len(lat)):
        nearby = sorted(
            other
            for row in range(rows[index] - 1, rows[index] + 2)
            for column in range(columns[index] - 1, columns[index] + 2)
            for other in cells.get((row, column), ())
            if other != index
        )
        if nearby:
            metres = haversine_m(lat[index], lon[index], lat[nearby], lon[nearby])
            walks = np.ceil(metres / WALK_M_PER_S).astype(int)
            for other, walk in zip(nearby, walks.tolist(), strict=True):
                if walk <= MAX_TRANSFER_WALK_S:
                    targets.append(other)
                    seconds.append(walk)
        offsets.append(len(targets))
    return np.array(offsets), np.array(targets, dtype=int), np.array(seconds, dtype=int)
