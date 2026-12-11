"""Check every hand-picked venue's map position against OpenStreetMap, and fix it.

    cd backend
    python scripts/fix_venue_locations.py            # report only
    python scripts/fix_venue_locations.py --apply    # write fixes to data/venues.json

For each venue it searches OpenStreetMap (Nominatim) for "<name>, <area>, <city>" and keeps
the match nearest the current position, within that city. Venues moved more than 150 m get
the new position. Venues it can't find are listed so they can be checked by hand; their
positions are left alone. Nominatim allows one request per second, so this takes about a
minute.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
VENUES = ROOT / "data" / "venues.json"
NOMINATIM = "https://nominatim.openstreetmap.org/search"
HEADERS = {"User-Agent": "DatePilot venue check (github.com/sudarsan2507-hue/DatePilot)"}
MOVE_IF_OVER_M = 150
SAME_CITY_KM = 40  # a match further than this from the old spot is a different place


def km(a: tuple[float, float], b: tuple[float, float]) -> float:
    p = math.pi / 180
    h = math.sin((b[0] - a[0]) * p / 2) ** 2 + math.cos(a[0] * p) * math.cos(b[0] * p) * math.sin((b[1] - a[1]) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def clean_name(name: str) -> str:
    # "Dakshin - Crowne Plaza" -> try "Dakshin" too; "Peshawri (ITC Grand Chola)" -> "Peshawri"
    return name.split(" - ")[0].split(" (")[0].strip()


def search(client: httpx.Client, query: str) -> list[dict]:
    r = client.get(NOMINATIM, params={"q": query, "format": "jsonv2", "limit": 5, "countrycodes": "in"})
    r.raise_for_status()
    time.sleep(1.1)  # Nominatim usage policy: max 1 request per second
    return r.json()


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--apply", action="store_true", help="write the fixes to data/venues.json")
    args = ap.parse_args()

    venues = json.loads(VENUES.read_text(encoding="utf-8"))
    moved, missing = [], []
    with httpx.Client(timeout=20, headers=HEADERS) as client:
        for v in venues:
            city = v.get("city") or "Chennai"
            old = (v["lat"], v["lng"])
            best = None
            for q in dict.fromkeys([f"{v['name']}, {v['area']}, {city}", f"{clean_name(v['name'])}, {city}"]):
                try:
                    hits = search(client, q)
                except httpx.HTTPError as exc:
                    print(f"  ! {v['id']}: {exc}", file=sys.stderr)
                    continue
                for h in hits:
                    pos = (float(h["lat"]), float(h["lon"]))
                    d = km(old, pos)
                    if d <= SAME_CITY_KM and (best is None or d < best[1]):
                        best = (pos, d, h.get("display_name", ""))
                if best:
                    break
            if not best:
                missing.append(v)
                print(f"?  {v['id']:7} {v['name']}: not found on OpenStreetMap")
                continue
            pos, d, label = best
            if d * 1000 > MOVE_IF_OVER_M:
                moved.append((v, pos, d))
                print(f"-> {v['id']:7} {v['name']}: moved {d * 1000:.0f} m  ({label[:70]})")
                if args.apply:
                    v["lat"], v["lng"] = round(pos[0], 5), round(pos[1], 5)
            else:
                print(f"ok {v['id']:7} {v['name']}")

    print(f"\n{len(moved)} moved, {len(missing)} not found, {len(venues) - len(moved) - len(missing)} already right.")
    if missing:
        print("Check these by hand (they may have closed or use another name):")
        for v in missing:
            print(f"  - {v['id']} {v['name']} ({v['area']})")
    if args.apply and moved:
        VENUES.write_text(json.dumps(venues, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"Wrote {VENUES.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
