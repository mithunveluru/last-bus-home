import json
import shutil
import subprocess
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from pipeline import build as builder
from pipeline.source import ROOT, load_source

TOY = ROOT / "tests" / "fixtures" / "toy"
REAL_DATA = ROOT / "web" / "public" / "data"


@pytest.fixture
def toy_feed(tmp_path: Path) -> Path:
    """A private copy of the toy feed that a test may damage."""
    return Path(shutil.copytree(TOY, tmp_path / "feed"))


@pytest.fixture
def run_build(tmp_path: Path) -> Callable[..., tuple[Path, dict[str, Any]]]:
    def run(feed: Path = TOY, name: str = "out") -> tuple[Path, dict[str, Any]]:
        out = tmp_path / name
        report = tmp_path / f"{name}-quality.json"
        builder.build(feed, load_source(), out, report)
        return out, json.loads(report.read_text(encoding="utf-8"))

    return run


@pytest.fixture(scope="session")
def ask_engine() -> Callable[[Path, list[dict[str, Any]]], list[list[int | None]]]:
    """Runs queries through the browser engine under Node."""

    def ask(data_dir: Path, queries: list[dict[str, Any]]) -> list[list[int | None]]:
        node = shutil.which("node")
        assert node, "node is required"
        result = subprocess.run(
            [node, str(ROOT / "web" / "tools" / "query.ts"), str(data_dir)],
            input=json.dumps(queries),
            capture_output=True,
            text=True,
            check=False,
            timeout=120,
        )
        assert result.returncode == 0, result.stderr
        return json.loads(result.stdout)

    return ask
