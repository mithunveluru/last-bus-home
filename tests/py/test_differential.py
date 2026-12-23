"""The browser engine must agree with the independent reference at every stop."""

import random
from collections.abc import Callable

import pytest

from tests.py.conftest import REAL_DATA
from tests.py.reference import Network, home, leave

PIN_COUNT = 25
SEED = 20260427
Answers = list[int | None]


def random_queries(network: Network, mode: str) -> list[dict]:
    """Pins scattered around random stops, so that most of them have buses to scan."""
    rng = random.Random(SEED)
    queries = []
    for _ in range(PIN_COUNT):
        stop = rng.randrange(len(network.lat))
        queries.append(
            {
                "mode": mode,
                "lat": network.lat[stop] + rng.uniform(-0.004, 0.004),
                "lon": network.lon[stop] + rng.uniform(-0.004, 0.004),
                "depart": 72_000 + 300 * rng.randrange(49),
                "maxTravel": rng.choice([3600, 5400, 7200]),
            }
        )
    return queries


@pytest.fixture(scope="module")
def network() -> Network:
    return Network.load(REAL_DATA)


@pytest.mark.parametrize(("mode", "reference"), [("leave", leave), ("home", home)])
def test_engine_matches_reference_on_real_data(
    network: Network,
    ask_engine: Callable[..., list[Answers]],
    mode: str,
    reference: Callable[..., Answers],
) -> None:
    queries = random_queries(network, mode)
    answers = ask_engine(REAL_DATA, queries)
    compared = reached = 0
    for query, answer in zip(queries, answers, strict=True):
        expected = reference(
            network, query["lat"], query["lon"], query["depart"], query["maxTravel"]
        )
        assert len(answer) == len(expected)
        wrong = [stop for stop, time in enumerate(answer) if time != expected[stop]]
        assert not wrong, f"{query}: {len(wrong)} stops differ, first {wrong[0]}"
        compared += len(expected)
        reached += sum(value is not None for value in expected)
    print(f"{mode}: {compared} stop results compared, {reached} reachable, 0 mismatches")
    assert reached > 1000, "the pins barely reach anything, so the comparison proves little"
