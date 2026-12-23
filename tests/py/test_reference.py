"""Hand-worked cases for the reference search, plus a comparison with exhaustive enumeration."""

from __future__ import annotations

import gzip
import json
import math
import random
import struct
from collections.abc import Sequence
from functools import cache
from pathlib import Path

import pytest

from tests.py.reference import (
    EARTH_RADIUS_M,
    WALK_METRES_PER_SECOND,
    Network,
    home,
    leave,
    walk_seconds,
)

PIN = (13.0, 80.0)
T = 72_000  # 20:00
FAR = None
Hop = tuple[int, int, int, int, int]  # trip, from, to, dep, arr
Footpath = tuple[int, int, int]  # stop, stop, seconds


def make(pin_walks: list[int | None], hops: list[Hop], paths: Sequence[Footpath] = ()) -> Network:
    """Stops lie due north of the pin, at the given walk in seconds, or far out of range."""
    lat = []
    for index, seconds in enumerate(pin_walks):
        # Half a second short of the target, so that rounding up lands exactly on it.
        metres = 9_000 + index if seconds is FAR else (seconds - 0.5) * WALK_METRES_PER_SECOND
        lat.append(PIN[0] + math.degrees(metres / EARTH_RADIUS_M))
    footpaths: list[list[tuple[int, int]]] = [[] for _ in pin_walks]
    for a, b, seconds in paths:
        footpaths[a].append((b, seconds))
        footpaths[b].append((a, seconds))
    return Network(
        lat,
        [PIN[1]] * len(lat),
        dep=[h[3] for h in hops],
        arr=[h[4] for h in hops],
        origin=[h[1] for h in hops],
        target=[h[2] for h in hops],
        trip=[h[0] for h in hops],
        footpaths=footpaths,
    )


def go(network: Network, depart: int = T, max_travel: int = 5400) -> list[int | None]:
    return leave(network, *PIN, depart, max_travel)


def back(network: Network, depart: int = T, max_travel: int = 5400) -> list[int | None]:
    return home(network, *PIN, depart, max_travel)


def test_walk_seconds() -> None:
    # One degree of latitude is 6371000 * pi / 180 = 111194.93 m; at 0.961538 m/s that is
    # 115642.7 s, rounded up.
    assert walk_seconds(13.0, 80.0, 14.0, 80.0) == 115_643
    assert walk_seconds(13.0, 80.0, 13.0, 80.0) == 0


# --- leave ---


def test_leave_access_walk_limit_is_inclusive() -> None:
    assert go(make([600, 601], [])) == [T + 600, None]


def test_leave_direct_ride_and_unreached_stop() -> None:
    assert go(make([100, FAR, FAR], [(0, 0, 1, T + 500, T + 900)])) == [T + 100, T + 900, None]


@pytest.mark.parametrize(("dep", "expected"), [(T + 160, T + 500), (T + 159, None)])
def test_leave_first_boarding_needs_60_seconds(dep: int, expected: int | None) -> None:
    assert go(make([100, FAR], [(0, 0, 1, dep, T + 500)]))[1] == expected


@pytest.mark.parametrize(("dep", "expected"), [(T + 460, T + 800), (T + 459, None)])
def test_leave_transfer_needs_60_seconds(dep: int, expected: int | None) -> None:
    hops = [(0, 0, 1, T + 200, T + 400), (1, 1, 2, dep, T + 800)]
    assert go(make([100, FAR, FAR], hops))[2] == expected


def test_leave_staying_aboard_needs_no_buffer() -> None:
    hops = [(0, 0, 1, T + 200, T + 400), (0, 1, 2, T + 400, T + 600)]
    assert go(make([100, FAR, FAR], hops)) == [T + 100, T + 400, T + 600]


@pytest.mark.parametrize(("dep", "expected"), [(T + 560, T + 800), (T + 559, None)])
def test_leave_footpath_transfer(dep: int, expected: int | None) -> None:
    # Alight 400, walk 100 to stop 2 at 500, buffer to 560.
    hops = [(0, 0, 1, T + 200, T + 400), (1, 2, 3, dep, T + 800)]
    network = make([100, FAR, FAR, FAR], hops, [(1, 2, 100)])
    assert go(network) == [T + 100, T + 400, T + 500, expected]


def test_leave_no_footpath_after_access_walk() -> None:
    assert go(make([100, FAR], [], [(0, 1, 50)])) == [T + 100, None]


def test_leave_footpaths_do_not_chain() -> None:
    network = make([100, FAR, FAR, FAR], [(0, 0, 1, T + 200, T + 400)], [(1, 2, 100), (2, 3, 100)])
    assert go(network) == [T + 100, T + 400, T + 500, None]


def test_leave_later_bus_arrival_still_allows_a_footpath() -> None:
    # Stop 2 is first reached on foot at 500. Trip 1 arrives there at 700, and only that rider
    # may walk on to stop 3 (800) and catch trip 2.
    hops = [
        (0, 0, 1, T + 200, T + 400),
        (1, 0, 2, T + 200, T + 700),
        (2, 3, 4, T + 860, T + 1000),
    ]
    network = make([100, FAR, FAR, FAR, FAR], hops, [(1, 2, 100), (2, 3, 100)])
    assert go(network) == [T + 100, T + 400, T + 500, T + 800, T + 1000]


def test_leave_later_bus_arrival_after_access_walk_still_allows_a_footpath() -> None:
    # Stop 1 is walkable from the pin (150), but stop 2 needs the ride arriving there at 400.
    network = make([100, 150, FAR], [(0, 0, 1, T + 200, T + 400)], [(1, 2, 100)])
    assert go(network) == [T + 100, T + 150, T + 500]


def test_leave_deadline_is_inclusive_for_every_kind_of_arrival() -> None:
    network = make([100, FAR, FAR], [(0, 0, 1, T + 200, T + 400)], [(1, 2, 100)])
    assert go(network, max_travel=500) == [T + 100, T + 400, T + 500]
    assert go(network, max_travel=499) == [T + 100, T + 400, None]
    assert go(network, max_travel=399) == [T + 100, None, None]
    assert go(network, max_travel=99) == [None, None, None]


def test_leave_past_midnight() -> None:
    depart = 86_400 - 600
    network = make([100, FAR], [(0, 0, 1, 86_500, 90_600)])
    assert go(network, depart) == [depart + 100, 90_600]


# --- home (the deadline is T + 5400 unless stated) ---


def test_home_walk_limit_is_inclusive() -> None:
    assert back(make([600, 601], [])) == [T + 4800, None]


def test_home_direct_ride() -> None:
    # Board at 500, so be there by 440.
    network = make([100, FAR, FAR], [(0, 1, 0, T + 500, T + 900)])
    assert back(network) == [T + 5300, T + 440, None]


@pytest.mark.parametrize(("arr", "expected"), [(T + 5300, T + 440), (T + 5301, None)])
def test_home_final_walk_deadline_is_inclusive(arr: int, expected: int | None) -> None:
    assert back(make([100, FAR], [(0, 1, 0, T + 500, arr)]))[1] == expected


@pytest.mark.parametrize(("dep", "expected"), [(T + 60, T), (T + 59, None)])
def test_home_answer_is_not_before_departure(dep: int, expected: int | None) -> None:
    assert back(make([100, FAR], [(0, 1, 0, dep, T + 900)]))[1] == expected


@pytest.mark.parametrize(("dep", "expected"), [(T + 460, T + 140), (T + 459, None)])
def test_home_transfer_needs_60_seconds(dep: int, expected: int | None) -> None:
    hops = [(0, 2, 1, T + 200, T + 400), (1, 1, 0, dep, T + 800)]
    assert back(make([100, FAR, FAR], hops))[2] == expected


def test_home_staying_aboard_needs_no_buffer() -> None:
    hops = [(0, 2, 1, T + 200, T + 400), (0, 1, 0, T + 400, T + 600)]
    assert back(make([100, FAR, FAR], hops)) == [T + 5300, T + 340, T + 140]


@pytest.mark.parametrize(("dep", "expected"), [(T + 560, T + 140), (T + 559, None)])
def test_home_footpath_between_rides(dep: int, expected: int | None) -> None:
    # Trip 0 puts the rider at stop 2 at 400; stop 1 is 100 away; trip 1 leaves stop 1.
    hops = [(0, 3, 2, T + 200, T + 400), (1, 1, 0, dep, T + 800)]
    network = make([100, FAR, FAR, FAR], hops, [(1, 2, 100)])
    assert back(network) == [T + 5300, dep - 60, dep - 160, expected]


def test_home_footpaths_do_not_chain() -> None:
    hops = [(0, 1, 0, T + 1000, T + 1200)]
    network = make([100, FAR, FAR, FAR], hops, [(1, 2, 100), (2, 3, 100)])
    assert back(network) == [T + 5300, T + 940, T + 840, None]


def test_home_no_footpath_before_final_walk() -> None:
    assert back(make([100, FAR], [], [(0, 1, 50)])) == [T + 5300, None]


def test_home_stop_offering_a_late_footpath_and_an_earlier_bus() -> None:
    # Stop 2: its own bus needs 440, but walking to stop 1 allows 1000 - 60 - 100 = 840.
    # Stop 3 may walk to stop 2 for that bus only (440 - 100 = 340), not on to stop 1.
    hops = [(0, 2, 0, T + 500, T + 900), (1, 1, 0, T + 1000, T + 1200)]
    network = make([100, FAR, FAR, FAR], hops, [(1, 2, 100), (2, 3, 100)])
    assert back(network) == [T + 5300, T + 940, T + 840, T + 340]


def test_home_past_midnight() -> None:
    depart = 86_400 - 600
    network = make([100, FAR], [(0, 1, 0, 88_000, 90_000)])
    assert back(network, depart) == [depart + 5300, 87_940]


# --- exhaustive comparison ---


def random_network(rng: random.Random) -> tuple[Network, list[int | None]]:
    stop_count = rng.randint(4, 7)
    pin_walks = [rng.choice([60, 300, 600]) if s < 2 else FAR for s in range(stop_count)]
    hops: list[Hop] = []
    for trip in range(rng.randint(3, 9)):
        time = T + 60 * rng.randint(0, 25)
        stops = rng.sample(range(stop_count), rng.randint(2, 4))
        for a, b in zip(stops, stops[1:], strict=False):
            arrival = time + 60 * rng.randint(1, 6)
            hops.append((trip, a, b, time, arrival))
            time = arrival + rng.choice([0, 0, 30])
    pairs = [(a, b) for a in range(stop_count) for b in range(a)]
    paths = [(a, b, 60 * rng.randint(1, 4)) for a, b in rng.sample(pairs, 3)]
    rng.shuffle(hops)
    return make(pin_walks, hops, paths), pin_walks


def visits(network: Network, stop: int, time: int, may_walk: bool) -> set[tuple[int, int, bool]]:
    """Every (stop, time, by bus) some legal journey passes through, by plain recursion."""
    hops = list(
        zip(network.trip, network.origin, network.target, network.dep, network.arr, strict=True)
    )

    @cache
    def ride(trip: int, at: int, now: int) -> frozenset[tuple[int, int, bool]]:
        found = {(at, now, True)} | wait(at, now, True)
        for next_trip, a, b, dep, arr in hops:
            if next_trip == trip and a == at and dep >= now:
                found |= ride(trip, b, arr)
        return frozenset(found)

    @cache
    def wait(at: int, now: int, walk_left: bool) -> frozenset[tuple[int, int, bool]]:
        found: set[tuple[int, int, bool]] = set()
        for trip, a, b, dep, arr in hops:
            if a == at and now + 60 <= dep:
                found |= ride(trip, b, arr)
        if walk_left:
            for neighbour, seconds in network.footpaths[at]:
                found |= {(neighbour, now + seconds, False)}
                found |= wait(neighbour, now + seconds, False)
        return frozenset(found)

    return set(wait(stop, time, may_walk))


def exhaustive_leave(
    network: Network, pin_walks: list[int | None], max_travel: int
) -> list[int | None]:
    times: list[list[int]] = [[] for _ in pin_walks]
    for start, seconds in enumerate(pin_walks):
        if seconds is not None and seconds <= max_travel:
            times[start].append(T + seconds)
            for stop, time, _ in visits(network, start, T + seconds, may_walk=False):
                if time <= T + max_travel:
                    times[stop].append(time)
    return [min(options, default=None) for options in times]


def gets_home(
    network: Network, pin_walks: list[int | None], stop: int, time: int, max_travel: int
) -> bool:
    ends = {(stop, time)} | {
        (s, t) for s, t, by_bus in visits(network, stop, time, may_walk=True) if by_bus
    }
    return any((walk := pin_walks[s]) is not None and t + walk <= T + max_travel for s, t in ends)


@pytest.mark.parametrize("seed", range(300))
def test_matches_exhaustive_enumeration(seed: int) -> None:
    rng = random.Random(seed)
    network, pin_walks = random_network(rng)
    max_travel = 60 * rng.randint(15, 45)
    assert go(network, max_travel=max_travel) == exhaustive_leave(network, pin_walks, max_travel)
    for stop, answer in enumerate(back(network, max_travel=max_travel)):
        if answer is None:
            assert not gets_home(network, pin_walks, stop, T, max_travel)
        else:
            assert answer >= T
            assert gets_home(network, pin_walks, stop, answer, max_travel)
            assert not gets_home(network, pin_walks, stop, answer + 1, max_travel)


def test_load_reads_the_binary_layout(tmp_path: Path) -> None:
    stops = {"id": ["a", "b"], "name": ["A", "B"], "lat": [13.0, 13.1], "lon": [80.0, 80.1]}
    (tmp_path / "stops.json").write_text(json.dumps(stops))
    # Two hops: 0 to 1 leaving at 90000, then 1 to 0 on another trip.
    columns = [90_000, 90_500, 90_300, 90_900, 0, 1, 1, 0, 7, 8]
    (tmp_path / "connections.bin.gz").write_bytes(gzip.compress(struct.pack("<11I", 2, *columns)))
    paths = struct.pack("<2I3I2I2H", 2, 2, 0, 1, 2, 1, 0, 258, 258)
    (tmp_path / "footpaths.bin.gz").write_bytes(gzip.compress(paths))

    network = Network.load(tmp_path)
    assert (network.dep, network.arr) == ([90_000, 90_500], [90_300, 90_900])
    assert (network.origin, network.target, network.trip) == ([0, 1], [1, 0], [7, 8])
    assert network.footpaths == [[(1, 258)], [(0, 258)]]
    assert network.lat == [13.0, 13.1]
