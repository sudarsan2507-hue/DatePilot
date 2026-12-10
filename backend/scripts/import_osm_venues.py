"""Pull real places from OpenStreetMap into data/venues_osm.json.

    cd backend
    python scripts/import_osm_venues.py            # all cities
    python scripts/import_osm_venues.py --soft     # never fail (used by the Render build)

Curated venues in data/venues.json stay the main source. The planner adds these
OSM venues as extra options, marked unverified, with estimated prices.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.services.osm_import import osm_elements_to_venues, overpass_query  # noqa: E402
from app.services.planner import CITY_CENTERS, TAMIL_NADU_LOCATIONS  # noqa: E402

OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
CURATED = ROOT / "data" / "venues.json"
OUT = ROOT / "data" / "venues_osm.json"


def fetch(query: str) -> list[dict]:
    last_error: Exception | None = None
    for url in OVERPASS_URLS:
        try:
            r = httpx.post(url, data={"data": query}, timeout=90,
                           headers={"User-Agent": "DatePilot venue import (github.com/sudarsan2507-hue/DatePilot)"})
            r.raise_for_status()
            return r.json().get("elements", [])
        except (httpx.HTTPError, ValueError) as exc:
            last_error = exc
            time.sleep(3)
    raise RuntimeError(f"Overpass unavailable: {last_error}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--soft", action="store_true", help="exit 0 even if the download fails")
    parser.add_argument("--per-slot", type=int, default=40, help="max venues per slot type per city")
    parser.add_argument("--radius", type=int, default=15000, help="search radius in metres")
    args = parser.parse_args()

    curated = json.loads(CURATED.read_text(encoding="utf-8"))
    all_venues: list[dict] = []
    for city_key, (lat, lng) in CITY_CENTERS.items():
        city = city_key.title()
        names = {v["name"] for v in curated if (v.get("city") or "Chennai").lower() == city_key}
        try:
            elements = fetch(overpass_query(lat, lng, args.radius))
        except RuntimeError as exc:
            print(f"{city}: {exc}", file=sys.stderr)
            if args.soft:
                continue
            return 1
        venues = osm_elements_to_venues(elements, city, TAMIL_NADU_LOCATIONS.get(city_key, {}), names, args.per_slot)
        by_slot: dict[str, int] = {}
        for v in venues:
            by_slot[v["type"]] = by_slot.get(v["type"], 0) + 1
        print(f"{city}: {len(elements)} OSM places -> {len(venues)} venues {by_slot}")
        all_venues.extend(venues)
        time.sleep(2)  # be polite to the public Overpass servers

    if not all_venues:
        print("No venues imported; keeping the existing file.", file=sys.stderr)
        return 0 if args.soft else 1
    OUT.write_text(json.dumps(all_venues, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Wrote {len(all_venues)} venues to {OUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
