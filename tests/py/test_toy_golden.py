"""Hand-worked journeys on the toy feed, from GTFS files to engine answers.

Alpha (the stop with a hostile name), Bravo and Charlie lie on one line. Delta is 200 m north of
Charlie. The pin sits exactly on the first stop unless a test says otherwise.
"""

import json
from collections.abc import Callable
from pathlib import Path

import pytest

from pipeline.timetable import WALK_M_PER_S
from tests.py.reference import Network, home, leave

ALPHA = "<script>alert(1)</script>"
CHARLIE = "Charlie & Co"
PINS = {ALPHA: (13.0, 80.2), CHARLIE: (13.0, 80.26), "Echo": (13.03, 80.26)}
# 0.0018 degrees of latitude, rounded up to a whole second of walking.
CHARLIE_TO_DELTA_S = int(0.0018 * 111_194.93 / WALK_M_PER_S) + 1


def at(hours: int, minutes: int, seconds: int = 0) -> int:
    return hours * 3600 + minutes * 60 + seconds


@pytest.fixture
def ask(
    run_build: Callable[..., tuple[Path, dict]], ask_engine: Callable[..., list[list[int | None]]]
) -> Callable[..., dict[str, int | None]]:
    out, _ = run_build()
    names = json.loads((out / "stops.json").read_text(encoding="utf-8"))["name"]
    network = Network.load(out)

    def run(pin: str, depart: int, minutes: int = 90, mode: str = "leave") -> dict:
        lat, lon = PINS[pin]
        limit = minutes * 60
        query = {"mode": mode, "lat": lat, "lon": lon, "depart": depart, "maxTravel": limit}
        [answer] = ask_engine(out, [query])
        reference = leave if mode == "leave" else home
        assert answer == reference(network, lat, lon, depart, limit)
        return dict(zip(names, answer, strict=True))

    return run


def test_direct_ride(ask: Callable) -> None:
    reached = ask(ALPHA, at(20, 0))
    assert reached["Bravo"] == at(20, 20)
    assert reached[CHARLIE] == at(20, 30)


def test_transfer_with_exactly_the_buffer(ask: Callable) -> None:
    assert ask(ALPHA, at(20, 0))["Echo"] == at(20, 35)


def test_missed_transfer(ask: Callable) -> None:
    # The bus to Golf leaves Bravo in the same minute the first bus arrives.
    assert ask(ALPHA, at(20, 0))["Golf"] is None


def test_footpath_transfer(ask: Callable) -> None:
    reached = ask(ALPHA, at(20, 0))
    assert reached["Delta"] == at(20, 30) + CHARLIE_TO_DELTA_S
    assert reached["Hotel"] == at(20, 47)


def test_trip_running_past_midnight(ask: Callable) -> None:
    reached = ask(ALPHA, at(23, 45))
    assert reached["Bravo"] == at(24, 5)
    assert reached[CHARLIE] == at(25, 10)


def test_early_trip_of_the_next_day_is_reached_after_midnight(ask: Callable) -> None:
    assert ask(CHARLIE, at(23, 55))["Echo"] == at(24, 40)


def test_travel_limit_cuts_the_ride_short(ask: Callable) -> None:
    reached = ask(ALPHA, at(23, 45), minutes=60)
    assert reached["Bravo"] == at(24, 5)
    assert reached[CHARLIE] is None


def test_loop_trip_returns_to_its_start(ask: Callable) -> None:
    # Missing the 21:00 call still leaves the 21:20 call of the same bus.
    reached = ask(ALPHA, at(21, 5))
    assert reached["Bravo"] is None
    assert reached[CHARLIE] == at(21, 40)


def test_unreachable_after_the_last_bus(ask: Callable) -> None:
    reached = ask(ALPHA, at(23, 50))
    assert {name for name, time in reached.items() if time is not None} == {ALPHA}


def test_get_home(ask: Callable) -> None:
    latest = ask("Echo", at(20, 0), mode="home")
    # The 20:21 from Bravo, or the 20:10 from Alpha that connects to it.
    assert latest["Bravo"] == at(20, 20)
    assert latest[ALPHA] == at(20, 9)
    assert latest["Golf"] is None
