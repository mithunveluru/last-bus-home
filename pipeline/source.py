"""Fetch the pinned feed and refuse anything that is not the pinned file."""

import hashlib
import json
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
SOURCE_FILE = ROOT / "data" / "SOURCE.json"
RAW_ZIP = ROOT / "data" / "raw" / "chennai-unified-gtfs.zip"


class SourceError(RuntimeError):
    pass


def load_source(path: Path = SOURCE_FILE) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def sha256_of(path: Path) -> str:
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def download(url: str, target: Path) -> None:
    if not url.startswith("https://"):
        raise SourceError(f"feed url must be https: {url}")
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(".part")
    with urllib.request.urlopen(url, timeout=60) as response:  # noqa: S310
        partial.write_bytes(response.read())
    partial.replace(target)


def ensure_feed(zip_path: Path, source_path: Path, accept_new_hash: bool = False) -> dict[str, Any]:
    """Return the source record for a zip whose hash matches the pin."""
    source = load_source(source_path)
    if not zip_path.exists():
        download(source["url"], zip_path)
    actual = sha256_of(zip_path)
    if actual != source["sha256"]:
        if not accept_new_hash:
            raise SourceError(
                f"feed hash {actual} does not match pinned {source['sha256']}. "
                "Look at what changed upstream, then rerun with --accept-new-hash."
            )
        source["sha256"] = actual
        source["bytes"] = zip_path.stat().st_size
        source_path.write_text(json.dumps(source, indent=2) + "\n", encoding="utf-8")
    return source
