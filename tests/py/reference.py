"""Reference journey search over the built data, used to check the web engine.

Both searches settle labels in time order with a heap. A label is one of three kinds:

* RIDE: aboard one hop of one trip.
* FOOT: at a stop with no walk left, so the only option is to board a bus.
* FREE: at a stop with one footpath walk still available.

Keeping FOOT and FREE apart matters: an early FOOT arrival does not replace a later FREE one,
because only the FREE rider may still walk to a neighbouring stop.
"""

from __future__ import annotations

import gzip
import json
import math
from array import array
from bisect import bisect_left, bisect_right
from heapq import heappop, heappush
from pathlib import Path

EARTH_RADIUS_M = 6_371_000
WALK_METRES_PER_SECOND = 4.5 / 3.6 / 1.3
MAX_PIN_WALK = 600
BOARDING_BUFFER = 60

RIDE, FOOT, FREE = 0, 1, 2


def walk_seconds(lat1: float, lon1: float, lat2: float, lon2: float) -> int:
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    half_dphi = (phi2 - phi1) / 2
    half_dlambda = math.radians(lon2 - lon1) / 2
    h = math.sin(half_dphi) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(half_dlambda) ** 2
    metres = 2 * EARTH_RADIUS_M * math.asin(math.sqrt(h))
    return math.ceil(metres / WALK_METRES_PER_SECOND)


def read_ints(data: bytes, typecode: str, start: int, count: int) -> list[int]:
    """Read little-endian unsigned integers: typecode "I" is 32-bit, "H" is 16-bit."""
    size = array(typecode).itemsize
    values = memoryview(data)[start : start + count * size]
    if len(values) != count * size:
        raise ValueError("file is shorter than its header says")
    return [int.from_bytes(values[i : i + size], "little") for i in range(0, len(values), size)]


class Network:
    """Stops, hops and footpaths. Hop i runs origin[i] to target[i], dep[i] to arr[i]."""

    def __init__(
        self,
        lat: list[float],
        lon: list[float],
        dep: list[int],
        arr: list[int],
        origin: list[int],
        target: list[int],
        trip: list[int],
        footpaths: list[list[tuple[int, int]]],
    ) -> None:
        self.lat, self.lon = lat, lon
        self.dep, self.arr = dep, arr
        self.origin, self.target, self.trip = origin, target, trip
        self.footpaths = footpaths  # per stop: (neighbour, seconds)

        self.departures: list[list[int]] = [[] for _ in lat]  # hops leaving a stop, by dep
        self.arrivals: list[list[int]] = [[] for _ in lat]  # hops reaching a stop, by arr
        self.next_hop: list[int | None] = [None] * len(dep)
        self.previous_hop: list[int | None] = [None] * len(dep)
        self._index_hops()

    def _index_hops(self) -> None:
        last_of_trip: dict[int, int] = {}
        for hop in sorted(range(len(self.dep)), key=lambda i: (self.dep[i], self.arr[i])):
            self.departures[self.origin[hop]].append(hop)
            self.arrivals[self.target[hop]].append(hop)
            previous = last_of_trip.get(self.trip[hop])
            if previous is not None:
                if self.target[previous] != self.origin[hop] or self.arr[previous] > self.dep[hop]:
                    raise ValueError(f"trip {self.trip[hop]} is not a continuous chain of hops")
                self.next_hop[previous] = hop
                self.previous_hop[hop] = previous
            last_of_trip[self.trip[hop]] = hop
        for hops in self.arrivals:
            hops.sort(key=self.arr.__getitem__)

    @classmethod
    def load(cls, data_dir: Path) -> Network:
        stops = json.loads((data_dir / "stops.json").read_text(encoding="utf-8"))

        data = gzip.decompress((data_dir / "connections.bin.gz").read_bytes())
        (count,) = read_ints(data, "I", 0, 1)
        dep, arr, origin, target, trip = (
            read_ints(data, "I", 4 + 4 * count * column, count) for column in range(5)
        )

        data = gzip.decompress((data_dir / "footpaths.bin.gz").read_bytes())
        stop_count, edge_count = read_ints(data, "I", 0, 2)
        if stop_count != len(stops["lat"]):
            raise ValueError("footpaths and stops disagree on the number of stops")
        targets_at = 8 + 4 * (stop_count + 1)
        offsets = read_ints(data, "I", 8, stop_count + 1)
        targets = read_ints(data, "I", targets_at, edge_count)
        seconds = read_ints(data, "H", targets_at + 4 * edge_count, edge_count)
        edges = list(zip(targets, seconds, strict=True))
        footpaths = [edges[offsets[s] : offsets[s + 1]] for s in range(stop_count)]

        return cls(stops["lat"], stops["lon"], dep, arr, origin, target, trip, footpaths)

    def pin_walks(self, lat: float, lon: float) -> list[tuple[int, int]]:
        """(stop, seconds) for every stop within walking range of the pin."""
        walks = (
            (stop, walk_seconds(lat, lon, stop_lat, stop_lon))
            for stop, (stop_lat, stop_lon) in enumerate(zip(self.lat, self.lon, strict=True))
        )
        return [(stop, seconds) for stop, seconds in walks if seconds <= MAX_PIN_WALK]

    def hops_leaving(self, stop: int, earliest: int, latest: int) -> list[int]:
        hops = self.departures[stop]
        first = bisect_left(hops, earliest, key=self.dep.__getitem__)
        return hops[first : bisect_right(hops, latest, key=self.dep.__getitem__)]

    def hops_reaching(self, stop: int, earliest: int, latest: int) -> list[int]:
        hops = self.arrivals[stop]
        first = bisect_left(hops, earliest, key=self.arr.__getitem__)
        return hops[first : bisect_right(hops, latest, key=self.arr.__getitem__)]


def leave(
    network: Network, lat: float, lon: float, depart: int, max_travel: int
) -> list[int | None]:
    """Earliest time the rider can be at each stop, or None."""
    deadline = depart + max_travel
    earliest: list[int | None] = [None] * len(network.lat)
    settled: set[tuple[int, int]] = set()
    queued_rides: set[int] = set()  # a ride has one fixed time, so queueing it once is enough
    heap: list[tuple[int, int, int]] = []  # (time, kind, stop or hop)

    def push(time: int, kind: int, item: int) -> None:
        if time > deadline or (kind, item) in settled or (kind == RIDE and item in queued_rides):
            return
        if kind == RIDE:
            queued_rides.add(item)
        heappush(heap, (time, kind, item))

    for stop, seconds in network.pin_walks(lat, lon):
        push(depart + seconds, FOOT, stop)

    while heap:
        time, kind, item = heappop(heap)
        if (kind, item) in settled:
            continue
        settled.add((kind, item))

        if kind == RIDE:  # time is the arrival at the end of the hop
            push(time, FREE, network.target[item])
            following = network.next_hop[item]
            if following is not None:
                push(network.arr[following], RIDE, following)
            continue

        if earliest[item] is None:
            earliest[item] = time
        for hop in network.hops_leaving(item, time + BOARDING_BUFFER, deadline):
            push(network.arr[hop], RIDE, hop)
        if kind == FREE:
            for neighbour, seconds in network.footpaths[item]:
                push(time + seconds, FOOT, neighbour)

    return earliest


def home(
    network: Network, lat: float, lon: float, depart: int, max_travel: int
) -> list[int | None]:
    """Latest time a rider can be at each stop and still reach the pin in time, or None.

    Labels run backwards from the deadline, latest first. A label means "a rider in this
    situation no later than this time gets home"; for RIDE the time is the hop's departure.
    """
    deadline = depart + max_travel
    latest: list[int | None] = [None] * len(network.lat)
    settled: set[tuple[int, int]] = set()
    queued_rides: set[int] = set()  # a ride has one fixed time, so queueing it once is enough
    heap: list[tuple[int, int, int]] = []  # (-time, kind, stop or hop)

    def push(time: int, kind: int, item: int) -> None:
        if time < depart or (kind, item) in settled or (kind == RIDE and item in queued_rides):
            return
        if kind == RIDE:
            queued_rides.add(item)
        heappush(heap, (-time, kind, item))

    for stop, seconds in network.pin_walks(lat, lon):
        push(deadline - seconds, FREE, stop)

    while heap:
        negative_time, kind, item = heappop(heap)
        time = -negative_time
        if (kind, item) in settled:
            continue
        settled.add((kind, item))

        if kind == RIDE:
            push(time - BOARDING_BUFFER, FOOT, network.origin[item])
            preceding = network.previous_hop[item]
            if preceding is not None:
                push(network.dep[preceding], RIDE, preceding)
        elif kind == FOOT:
            push(time, FREE, item)
            for neighbour, seconds in network.footpaths[item]:  # footpaths are symmetric
                push(time - seconds, FREE, neighbour)
        else:
            latest[item] = time
            for hop in network.hops_reaching(item, depart, time):
                push(network.dep[hop], RIDE, hop)

    return latest
