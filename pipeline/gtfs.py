"""Read GTFS tables from a zip or folder and select the bus timetable."""

import re
import zipfile
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

EARTH_RADIUS_M = 6_371_000.0
DAY_S = 86_400
BUS_ROUTE_TYPE = "3"
MTC_AGENCY = "69"
MTC_SERVICE_PREFIX = "MTC"
ID_PATTERN = re.compile(r"^[A-Za-z0-9_.:-]{1,64}$")
TIME_PATTERN = re.compile(r"\s*(\d{1,3}):([0-5]\d):([0-5]\d)\s*\Z", re.ASCII)
SEQUENCE_PATTERN = re.compile(r"\s*\d{1,9}\s*\Z", re.ASCII)

TABLES: dict[str, list[str]] = {
    "agency": ["agency_id", "agency_name", "agency_timezone"],
    "calendar": ["service_id", "start_date", "end_date"],
    "routes": ["route_id", "route_short_name", "route_long_name", "route_type", "agency_id"],
    "trips": ["trip_id", "route_id", "service_id"],
    "stops": ["stop_id", "stop_name", "stop_lat", "stop_lon"],
    "stop_times": ["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence"],
}


class FeedError(ValueError):
    pass


@dataclass
class Feed:
    agency: pd.DataFrame
    calendar: pd.DataFrame
    routes: pd.DataFrame
    trips: pd.DataFrame
    stops: pd.DataFrame
    stop_times: pd.DataFrame


def read_feed(path: Path) -> Feed:
    tables: dict[str, pd.DataFrame] = {}
    archive = None if path.is_dir() else zipfile.ZipFile(path)
    try:
        for name, columns in TABLES.items():
            member = f"{name}.txt"
            try:
                handle = (path / member).open("rb") if archive is None else archive.open(member)
            except (KeyError, FileNotFoundError) as error:
                raise FeedError(f"feed has no {member}") from error
            with handle:
                # Categories keep 1.4M rows of repeated strings cheap.
                kind = "category" if name == "stop_times" else str
                table = pd.read_csv(
                    handle, dtype=kind, keep_default_na=False, encoding="utf-8-sig"
                )
            missing = [column for column in columns if column not in table.columns]
            if missing:
                raise FeedError(f"{member} is missing columns {missing}")
            tables[name] = table
    finally:
        if archive is not None:
            archive.close()
    for name, key in [("routes", "route_id"), ("trips", "trip_id"), ("stops", "stop_id")]:
        if tables[name][key].duplicated().any():
            raise FeedError(f"{name}.txt has duplicate {key} values")
    return Feed(**tables)


def parse_time(text: str) -> int:
    """Seconds since the start of the service day, or -1 if the text is not a time."""
    match = TIME_PATTERN.match(text)
    if not match:
        return -1
    hours, minutes, seconds = (int(part) for part in match.groups())
    return hours * 3600 + minutes * 60 + seconds


def map_unique(column: pd.Series, convert: object) -> np.ndarray:
    """Apply a scalar conversion once per distinct value."""
    as_category = column.astype("category")
    lookup = np.array([convert(str(value)) for value in as_category.cat.categories], dtype=np.int64)
    return lookup[as_category.cat.codes.to_numpy()] if len(column) else np.empty(0, dtype=np.int64)


def parse_sequence(text: str) -> int:
    return int(text) if SEQUENCE_PATTERN.match(text) else -1


def bus_trips(feed: Feed) -> pd.DataFrame:
    routes = feed.routes
    is_bus = (routes.route_type == BUS_ROUTE_TYPE) & (routes.agency_id == MTC_AGENCY)
    trips = feed.trips[feed.trips.service_id.str.startswith(MTC_SERVICE_PREFIX)]
    return trips.merge(
        routes.loc[is_bus, ["route_id", "route_short_name", "route_long_name"]], on="route_id"
    ).reset_index(drop=True)


def numeric_stops(stops: pd.DataFrame) -> pd.DataFrame:
    """Stops with float coordinates. Anything not on the globe becomes NaN."""
    result = stops[["stop_id", "stop_name"]].copy()
    lat = pd.to_numeric(stops.stop_lat, errors="coerce")
    lon = pd.to_numeric(stops.stop_lon, errors="coerce")
    valid = lat.between(-90, 90) & lon.between(-180, 180) & ~((lat == 0) & (lon == 0))
    result["lat"] = lat.where(valid)
    result["lon"] = lon.where(valid)
    return result


def haversine_m(
    lat_a: np.ndarray, lon_a: np.ndarray, lat_b: np.ndarray, lon_b: np.ndarray
) -> np.ndarray:
    phi_a, phi_b = np.radians(lat_a), np.radians(lat_b)
    half_lat = np.sin((phi_b - phi_a) / 2) ** 2
    half_lon = np.sin(np.radians(np.subtract(lon_b, lon_a)) / 2) ** 2
    return 2 * EARTH_RADIUS_M * np.arcsin(
        np.sqrt(half_lat + np.cos(phi_a) * np.cos(phi_b) * half_lon)
    )


def sanitise_id(raw: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.:-]", "", raw)
