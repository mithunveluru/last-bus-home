"""Print late departures to compare by hand: python -m pipeline.spotcheck"""

import sys

import numpy as np

from pipeline.gtfs import read_feed
from pipeline.source import RAW_ZIP, SOURCE_FILE, ensure_feed
from pipeline.timetable import validate

TERMINALS = {
    "Koyambedu (CMBT)": ["M.G.R.Koyambedu Bus Terminus"],
    "T. Nagar": ["Thiyagarayanagar Terminus"],
    "Tambaram West": ["Tambaram West", "Tambaram West Bus Stand"],
}
FROM_S = 22 * 3600 + 30 * 60
PER_TERMINAL = 5


def hhmm(seconds: int) -> str:
    return f"{seconds // 3600 % 24:02d}:{seconds // 60 % 60:02d}"


def main() -> int:
    ensure_feed(RAW_ZIP, SOURCE_FILE)
    data = validate(read_feed(RAW_ZIP))
    visits, names = data.visits, data.stops.stop_name.str.strip().to_numpy()
    first = np.flatnonzero(np.diff(visits.trip, prepend=-1))
    last = np.append(first[1:], len(visits.trip)) - 1
    print("| Terminal | Route | Leaves | Towards | Midway stop | Midway | Arrives |")
    print("|---|---|---|---|---|---|---|")
    for terminal, stop_names in TERMINALS.items():
        rows = {}
        for start, end in zip(first, last, strict=True):
            time = visits.dep[start]
            if names[visits.stop[start]] not in stop_names or time < FROM_S:
                continue
            trip = data.trips.iloc[visits.trip[start]]
            middle = (start + end) // 2
            towards = names[visits.stop[end]]
            # One bus per route and direction, the last of the night.
            key = (trip.route_short_name, towards)
            if key not in rows or time > rows[key][0]:
                rows[key] = (time, middle, end)
        for (route, towards), (time, middle, end) in sorted(
            rows.items(), key=lambda item: (-item[1][0], item[0])
        )[:PER_TERMINAL]:
            print(
                f"| {terminal} | {route} | {hhmm(time)} | {towards} "
                f"| {names[visits.stop[middle]]} | {hhmm(visits.arr[middle])} "
                f"| {hhmm(visits.arr[end])} |"
            )
    return 0


if __name__ == "__main__":
    sys.exit(main())
