"""Checks on the pinned feed: reproducible output and counts that add up."""

import json
from pathlib import Path

from pipeline.build import SIZE_BUDGET_BYTES, main
from pipeline.source import ROOT
from tests.py.conftest import REAL_DATA


def test_rebuild_is_identical_and_the_report_reconciles(tmp_path: Path) -> None:
    report_path = tmp_path / "quality.json"
    assert main(["--out", str(tmp_path / "out"), "--report", str(report_path)]) == 0
    rebuilt = sorted(path.name for path in (tmp_path / "out").iterdir())
    assert rebuilt == sorted(path.name for path in REAL_DATA.iterdir())
    for name in rebuilt:
        assert (tmp_path / "out" / name).read_bytes() == (REAL_DATA / name).read_bytes(), name
    assert report_path.read_bytes() == (ROOT / "build" / "quality.json").read_bytes()

    report = json.loads(report_path.read_text(encoding="utf-8"))
    given, kept, lost = report["input"], report["accepted"], report["rejected"]
    assert given["tripsMtcBus"] + given["tripsExcludedNotMtcBus"] == given["tripsAllAgencies"]
    assert kept["trips"] + lost["total"] == given["tripsMtcBus"]
    assert lost["total"] == len(lost["trips"]) == sum(lost["byReason"].values())
    assert sum(kept["tripsByService"].values()) == kept["trips"]
    hops, skipped = report["hops"], report["misplacedVisitsSkipped"]["total"]
    assert hops["total"] == kept["stopTimes"] - kept["trips"]
    assert hops["afterSkippingMisplacedVisits"] == hops["total"] - skipped
    # Both were checked by hand. Another stop here means the rule may be removing real calls.
    assert report["misplacedVisitsSkipped"]["stops"] == ["MTC-2509", "MTC-5677"]
    assert report["output"]["totalGzipBytes"] <= SIZE_BUDGET_BYTES
