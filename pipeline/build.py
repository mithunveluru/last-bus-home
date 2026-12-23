"""Build the browser timetable: python -m pipeline.build"""

import argparse
import gzip
import json
import sys
from pathlib import Path
from typing import Any

import numpy as np

from pipeline.gtfs import ID_PATTERN, FeedError, read_feed, sanitise_id
from pipeline.source import RAW_ZIP, ROOT, SOURCE_FILE, SourceError, ensure_feed
from pipeline.timetable import (
    FAST_KMH,
    SLOW_KMH,
    WINDOW_END_S,
    WINDOW_START_S,
    drop_visits,
    evening_connections,
    footpaths,
    make_hops,
    misplaced_visits,
    validate,
)

SIZE_BUDGET_BYTES = 3_000_000
ATTRIBUTION = "UngalSoththu / ChennaiGTFS, from MTC Chennai timetables"


def u32(*arrays: np.ndarray | list[int]) -> bytes:
    return b"".join(np.asarray(array, dtype="<u4").tobytes() for array in arrays)


def to_json(value: Any) -> bytes:  # noqa: ANN401
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    return text.encode("utf-8")


def clean_ids(raw_ids: list[str]) -> list[str]:
    ids = [sanitise_id(raw) for raw in raw_ids]
    bad = [raw for raw, clean in zip(raw_ids, ids, strict=True) if not ID_PATTERN.match(clean)]
    if bad:
        raise FeedError(f"{len(bad)} stop ids are unusable after cleaning, first: {bad[0]!r}")
    if len(set(ids)) != len(ids):
        raise FeedError("two stop ids become identical after cleaning")
    return ids


def build(feed_path: Path, source: dict[str, Any], out_dir: Path, report_path: Path) -> dict:
    data = validate(read_feed(feed_path))
    raw_hops = make_hops(data.visits, data.stops)
    misplaced = misplaced_visits(data.visits, data.stops)
    hops = make_hops(drop_visits(data.visits, misplaced), data.stops)
    connections = evening_connections(hops)
    if not len(connections):
        raise FeedError("no departures between 20:00 and 26:00")

    # Dense numbering covers only stops and trips with an evening connection.
    visits = drop_visits(data.visits, misplaced)
    used_stops = np.union1d(connections.origin, connections.target)
    used_trips, trip_index = np.unique(connections.trip, return_inverse=True)
    trip_count = int(hops.trip.max()) + 1
    base_trip = used_trips % trip_count
    first_row = np.searchsorted(visits.trip, base_trip, side="left")
    last_row = np.searchsorted(visits.trip, base_trip, side="right") - 1

    # A trip may start or end at a stop with no evening service, so ends are kept as names.
    clean_names = np.array([" ".join(name.split()) for name in data.stops.stop_name])
    ends = clean_names[visits.stop[np.concatenate([first_row, last_row])]]
    places, end_index = np.unique(ends, return_inverse=True)
    origin_index, destination_index = np.split(end_index, 2)

    trip_routes = data.trips.route_id.to_numpy()[base_trip]
    route_ids, route_index = np.unique(trip_routes.astype(str), return_inverse=True)
    names = data.trips.drop_duplicates("route_id").set_index("route_id").route_short_name

    stops = data.stops.iloc[used_stops]
    lat = stops.lat.round(5).to_numpy()
    lon = stops.lon.round(5).to_numpy()
    offsets, targets, seconds = footpaths(lat, lon)

    files = {
        "connections.bin": u32(
            [len(connections)],
            connections.dep,
            connections.arr,
            np.searchsorted(used_stops, connections.origin),
            np.searchsorted(used_stops, connections.target),
            trip_index,
        ),
        "footpaths.bin": u32([len(lat), len(targets)], offsets, targets)
        + seconds.astype("<u2").tobytes(),
        "trips.bin": u32([len(used_trips)], route_index, origin_index, destination_index),
        "stops.json": to_json(
            {
                "id": clean_ids(stops.stop_id.tolist()),
                "name": clean_names[used_stops].tolist(),
                "lat": lat.tolist(),
                "lon": lon.tolist(),
            }
        ),
        "names.json": to_json(
            {
                "route": [" ".join(names[key].split()) for key in route_ids],
                "place": places.tolist(),
            }
        ),
    }
    counts = {
        "stops": len(lat),
        "connections": len(connections),
        "trips": len(used_trips),
        "routes": len(route_ids),
        "footpaths": len(targets),
    }
    files["meta.json"] = to_json(
        {
            "feedSha256": source["sha256"],
            "feedCommit": source["commit"],
            "feedDate": source["commitDate"],
            "collected": source["collected"],
            "attribution": ATTRIBUTION,
            "windowStart": WINDOW_START_S,
            "windowEnd": WINDOW_END_S,
            "counts": counts,
        }
    )

    out_dir.mkdir(parents=True, exist_ok=True)
    sizes = {}
    for name, content in files.items():
        packed = gzip.compress(content, compresslevel=9, mtime=0)
        sizes[name] = {"bytes": len(content), "gzipBytes": len(packed)}
        if name.endswith(".bin"):
            # Few static hosts compress binary files, so ship them already packed.
            (out_dir / f"{name}.gz").write_bytes(packed)
        else:
            (out_dir / name).write_bytes(content)
    total = sum(size["gzipBytes"] for size in sizes.values())
    if total > SIZE_BUDGET_BYTES:
        raise FeedError(f"output is {total} bytes gzipped, over the {SIZE_BUDGET_BYTES} budget")

    touched = data.stops.iloc[np.unique(data.visits.stop[misplaced])]
    report = data.report | {
        "hops": {
            "total": len(raw_hops),
            "fasterThan80Kmh": int((raw_hops.kmh > FAST_KMH).sum()),
            "slowerThan3Kmh": int((raw_hops.kmh < SLOW_KMH).sum()),
            "afterSkippingMisplacedVisits": len(hops),
        },
        "misplacedVisitsSkipped": {
            "total": int(misplaced.sum()),
            "stops": touched.stop_id.tolist(),
        },
        "output": {
            "counts": counts,
            "nextServiceDayTrips": int((used_trips >= trip_count).sum()),
            "nextServiceDayConnections": int((connections.trip >= trip_count).sum()),
            "files": sizes,
            "totalGzipBytes": total,
        },
    }
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build the browser timetable from the GTFS feed.")
    parser.add_argument("--feed", type=Path, default=RAW_ZIP, help="GTFS zip or folder")
    parser.add_argument("--source", type=Path, default=SOURCE_FILE)
    parser.add_argument("--out", type=Path, default=ROOT / "web" / "public" / "data")
    parser.add_argument("--report", type=Path, default=ROOT / "build" / "quality.json")
    parser.add_argument("--accept-new-hash", action="store_true")
    options = parser.parse_args(argv)
    try:
        if options.feed.is_dir():
            source = json.loads(options.source.read_text(encoding="utf-8"))
        else:
            source = ensure_feed(options.feed, options.source, options.accept_new_hash)
        report = build(options.feed, source, options.out, options.report)
    except (SourceError, FeedError) as error:
        print(f"build failed: {error}", file=sys.stderr)
        return 1
    summary = {key: value for key, value in report.items() if key != "rejected"}
    summary["rejectedTrips"] = report["rejected"]["total"]
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
