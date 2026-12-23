import gzip
import hashlib
import json
import struct
import zipfile
from collections.abc import Callable
from pathlib import Path

import numpy as np
import pytest

from pipeline import source
from pipeline.gtfs import DAY_S, ID_PATTERN, FeedError, parse_time
from pipeline.timetable import MAX_TRANSFER_WALK_S, WALK_M_PER_S, footpaths

Build = Callable[..., tuple[Path, dict]]
A_STOP = "MTC-<script>alert(1)</script>"


def hhmm(hours: int, minutes: int) -> int:
    return hours * 3600 + minutes * 60


def read_connections(out: Path) -> np.ndarray:
    raw = gzip.decompress((out / "connections.bin.gz").read_bytes())
    (count,) = struct.unpack_from("<I", raw)
    return np.frombuffer(raw, dtype="<u4", offset=4).reshape(5, count)


def replace(feed: Path, table: str, old: str, new: str) -> None:
    path = feed / f"{table}.txt"
    text = path.read_text(encoding="utf-8")
    assert old in text
    path.write_text(text.replace(old, new), encoding="utf-8")


def rejected(report: dict) -> dict[str, str]:
    return {item["trip"]: item["reason"] for item in report["rejected"]["trips"]}


@pytest.mark.parametrize(
    ("text", "seconds"),
    [
        ("00:00:00", 0),
        ("20:05:30", 72330),
        ("25:10:00", 90600),
        ("7:01:00", 25260),
        ("", -1),
        ("24:60:00", -1),
        ("-1:00:00", -1),
        ("12:00", -1),
        ("noon", -1),
        ("१२:00:00", -1),
    ],
)
def test_parse_time(text: str, seconds: int) -> None:
    assert parse_time(text) == seconds


def test_toy_feed_builds_expected_connections(run_build: Build) -> None:
    out, report = run_build()
    stops = json.loads((out / "stops.json").read_text(encoding="utf-8"))
    names = stops["name"]
    hops = {
        (int(dep), int(arr), names[origin], names[target])
        for dep, arr, origin, target, _ in read_connections(out).T
    }
    assert (hhmm(20, 10), hhmm(20, 20), "<script>alert(1)</script>", "Bravo") in hops
    assert (hhmm(24, 5), hhmm(25, 10), "Bravo", "Charlie & Co") in hops
    assert "Xray" not in names, "metro only stops are left out"
    assert report["rejected"]["total"] == 0


def test_sequence_is_sorted_as_a_number(run_build: Build) -> None:
    # The direct trip numbers its stops 1, 2, 10. As text, 10 would come before 2.
    out, _ = run_build()
    dep, arr, *_ = read_connections(out)
    assert (arr > dep).all()
    assert (np.diff(dep.astype(int)) >= 0).all()


def test_trips_after_midnight_come_from_the_next_service_day(run_build: Build) -> None:
    out, report = run_build()
    dep, arr, *_ = read_connections(out)
    row = np.flatnonzero(dep == DAY_S + hhmm(0, 20))
    assert len(row) == 1
    assert arr[row[0]] == DAY_S + hhmm(0, 40)
    assert report["output"]["nextServiceDayTrips"] == 1


@pytest.mark.parametrize(
    ("table", "old", "new", "trip", "reason"),
    [
        ("stop_times", "20:35:00,20:35:00,MTC-E", "20:21:00,20:21:00,MTC-E", "MTC-transfer",
         "non_increasing_times"),
        ("stop_times", "20:35:00,20:35:00,MTC-E", "oops,oops,MTC-E", "MTC-transfer",
         "malformed_time"),
        ("stop_times", "20:35:00,20:35:00,MTC-E", ",,MTC-E", "MTC-transfer", "malformed_time"),
        ("stop_times", "20:35:00,20:35:00,MTC-E", "20:35:00,20:35:00,MTC-NOPE", "MTC-transfer",
         "unknown_stop"),
        ("stop_times", "MTC-transfer,20:35:00,20:35:00,MTC-E,2\n", "", "MTC-transfer",
         "too_few_stops"),
        ("stop_times", "20:35:00,20:35:00,MTC-E,2", "20:35:00,20:35:00,MTC-E,1", "MTC-transfer",
         "bad_stop_sequence"),
        ("stops", "Hotel,13.03000,80.28500", "Hotel,999,80.28500", "MTC-footpath",
         "invalid_stop_position"),
        ("stops", "Hotel,13.03000,80.28500", "Hotel,,", "MTC-footpath", "invalid_stop_position"),
        ("trips", "MTC-transfer,MTC-R2,MTC-Regular", "MTC-transfer,MTC-R2,MTC-Gone",
         "MTC-transfer", "unknown_service"),
    ],
)  # fmt: skip
def test_bad_trips_are_rejected_and_listed(
    toy_feed: Path, run_build: Build, table: str, old: str, new: str, trip: str, reason: str
) -> None:
    replace(toy_feed, table, old, new)
    _, report = run_build(toy_feed)
    assert rejected(report) == {trip: reason}
    assert report["rejected"]["byReason"][reason] == 1
    assert report["accepted"]["trips"] + 1 == report["input"]["tripsMtcBus"]


def test_missing_table_and_column_fail_the_build(toy_feed: Path, run_build: Build) -> None:
    replace(toy_feed, "stops", "stop_lat", "latitude")
    with pytest.raises(FeedError, match="stop_lat"):
        run_build(toy_feed)
    (toy_feed / "routes.txt").unlink()
    with pytest.raises(FeedError, match="routes.txt"):
        run_build(toy_feed)


def test_ids_are_cleaned_and_names_kept_as_text(run_build: Build) -> None:
    out, _ = run_build()
    stops = json.loads((out / "stops.json").read_text(encoding="utf-8"))
    assert all(ID_PATTERN.match(stop_id) for stop_id in stops["id"])
    assert "MTC-scriptalert1script" in stops["id"]
    assert "<script>alert(1)</script>" in stops["name"]
    shipped = "".join(path.read_text(encoding="utf-8") for path in out.glob("*.json"))
    assert "MTC-'/>" not in shipped, "service ids are never shipped"


def test_ids_that_collide_after_cleaning_fail_the_build(toy_feed: Path, run_build: Build) -> None:
    replace(toy_feed, "stops", "MTC-B,", "MTC-E<>,")
    replace(toy_feed, "stop_times", "MTC-B,", "MTC-E<>,")
    with pytest.raises(FeedError, match="identical"):
        run_build(toy_feed)


def test_misplaced_mid_trip_stop_is_skipped(toy_feed: Path, run_build: Build) -> None:
    # Bravo moves 40 km north, which no bus on the direct trip could visit in ten minutes.
    replace(toy_feed, "stops", "Bravo,13.00000", "Bravo,13.40000")
    out, report = run_build(toy_feed)
    assert report["misplacedVisitsSkipped"]["stops"] == ["MTC-B"]
    names = json.loads((out / "stops.json").read_text(encoding="utf-8"))["name"]
    hops = {(int(row[0]), names[row[2]], names[row[3]]) for row in read_connections(out).T}
    assert (hhmm(20, 10), "<script>alert(1)</script>", "Charlie & Co") in hops


def test_misplaced_visit_is_skipped_even_when_one_hop_looks_possible(
    toy_feed: Path, run_build: Build
) -> None:
    # 9 km there in 4 minutes is impossible. 9 km back in 16 is not, but the pair still is.
    replace(toy_feed, "stops", "Bravo,13.00000", "Bravo,13.08000")
    replace(toy_feed, "stop_times", "MTC-direct,20:20:00,20:20:00", "MTC-direct,20:14:00,20:14:00")
    _, report = run_build(toy_feed)
    assert report["misplacedVisitsSkipped"]["stops"] == ["MTC-B"]


def test_direct_express_hops_are_kept(toy_feed: Path, run_build: Build) -> None:
    # Two fast hops in a straight line, about 78 km/h, as on a bypass.
    replace(toy_feed, "stop_times", "MTC-direct,20:20:00,20:20:00", "MTC-direct,20:12:30,20:12:30")
    replace(toy_feed, "stop_times", "MTC-direct,20:30:00,20:30:00", "MTC-direct,20:15:00,20:15:00")
    _, report = run_build(toy_feed)
    assert report["misplacedVisitsSkipped"]["total"] == 0


def test_window_runs_to_exactly_two_in_the_morning(toy_feed: Path, run_build: Build) -> None:
    replace(toy_feed, "stop_times", "00:20:00,00:20:00", "02:00:00,02:00:00")
    replace(toy_feed, "stop_times", "00:40:00,00:40:00", "02:20:00,02:20:00")
    out, _ = run_build(toy_feed)
    assert DAY_S + hhmm(2, 0) in read_connections(out)[0]
    replace(toy_feed, "stop_times", "02:00:00,02:00:00", "02:00:01,02:00:01")
    out, _ = run_build(toy_feed, name="later")
    assert read_connections(out)[0].max() == hhmm(24, 5)


def test_trips_keep_their_route_and_ends(run_build: Build) -> None:
    out, _ = run_build()
    names = json.loads((out / "names.json").read_text(encoding="utf-8"))
    raw = gzip.decompress((out / "trips.bin.gz").read_bytes())
    (count,) = struct.unpack_from("<I", raw)
    route, origin, destination = np.frombuffer(raw, dtype="<u4", offset=4).reshape(3, count)
    dep, _, _, _, trip = read_connections(out)

    def leaving_at(time: int) -> tuple[str, str, str]:
        [index] = trip[dep == time]
        place = names["place"]
        return names["route"][route[index]], place[origin[index]], place[destination[index]]

    assert leaving_at(hhmm(20, 21)) == ("2B", "Bravo", "Echo")
    assert leaving_at(hhmm(20, 35)) == ("4D", "Delta", "Hotel")
    assert leaving_at(DAY_S + hhmm(0, 20)) == ("6F", "Charlie & Co", "Echo")


def test_same_input_gives_identical_bytes(run_build: Build) -> None:
    first, _ = run_build(name="first")
    second, _ = run_build(name="second")
    files = sorted(path.name for path in first.iterdir())
    assert files == sorted(path.name for path in second.iterdir())
    for name in files:
        assert (first / name).read_bytes() == (second / name).read_bytes(), name


def test_footpaths_match_a_full_comparison() -> None:
    rng = np.random.default_rng(7)
    lat, lon = 13 + rng.random(300) * 0.03, 80.2 + rng.random(300) * 0.03
    offsets, targets, seconds = footpaths(lat, lon)
    found = {
        (index, int(targets[edge])): int(seconds[edge])
        for index in range(300)
        for edge in range(offsets[index], offsets[index + 1])
    }
    expected = {}
    phi, lam = np.radians(lat), np.radians(lon)
    for a in range(300):
        cosine = np.sin(phi[a]) * np.sin(phi) + np.cos(phi[a]) * np.cos(phi) * np.cos(lam - lam[a])
        walks = np.arccos(np.clip(cosine, -1, 1)) * 6_371_000 / WALK_M_PER_S
        for b in np.flatnonzero(walks <= MAX_TRANSFER_WALK_S):
            if b != a:
                expected[(a, int(b))] = walks[b]
    assert found.keys() == expected.keys()
    assert all(abs(found[pair] - walk) <= 1.01 for pair, walk in expected.items())


def make_pin(tmp_path: Path, digest: str) -> tuple[Path, Path]:
    feed = tmp_path / "feed.zip"
    with zipfile.ZipFile(feed, "w") as archive:
        archive.writestr("x.txt", "x")
    pin = tmp_path / "SOURCE.json"
    digest = digest or hashlib.sha256(feed.read_bytes()).hexdigest()
    pin.write_text(json.dumps({"url": "https://example.org/x.zip", "sha256": digest}))
    return feed, pin


def test_changed_feed_is_refused(tmp_path: Path) -> None:
    feed, pin = make_pin(tmp_path, "0" * 64)
    before = pin.read_text()
    with pytest.raises(source.SourceError, match="does not match"):
        source.ensure_feed(feed, pin)
    assert pin.read_text() == before
    accepted = source.ensure_feed(feed, pin, accept_new_hash=True)
    assert accepted["sha256"] == source.sha256_of(feed)
    assert json.loads(pin.read_text())["sha256"] == accepted["sha256"]


def test_matching_feed_is_accepted(tmp_path: Path) -> None:
    feed, pin = make_pin(tmp_path, "")
    assert source.ensure_feed(feed, pin)["sha256"] == source.sha256_of(feed)
