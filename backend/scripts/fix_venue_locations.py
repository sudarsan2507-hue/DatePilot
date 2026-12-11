"""Check every hand-picked venue's map position against OpenStreetMap, and fix it.

    cd backend
    python scripts/fix_venue_locations.py            # report only
    python scripts/fix_venue_locations.py --apply    # write fixes to data/venues.json

Strict on purpose, because a wrong "fix" is worse than none:
- searches only within about 3 km of the venue's current position,
- accepts a result only when its name really matches the venue (or the place it's inside,
  like the hotel for a hotel restaurant),
- moves a venue only if it's more than 150 m off.
Venues it can't match are listed for a hand check and left alone. Nominatim allows one
request per second, so this takes a couple of minutes.
"""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
import time
import unicodedata
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
VENUES = ROOT / "data" / "venues.json"
NOMINATIM = "https://nominatim.openstreetmap.org/search"
HEADERS = {"User-Agent": "DatePilot venue check (github.com/sudarsan2507-hue/DatePilot)"}
MOVE_IF_OVER_M = 150
SEARCH_BOX_DEG = 0.03  # about 3.3 km each way
MIN_NAME_MATCH = 0.6

# What OpenStreetMap calls the place, when our name describes an outing at it.
OSM_NAMES = {
    "chn-01": ["Amethyst"],
    "chn-03": ["The Savera", "Savera Hotel"],
    "chn-10": ["Crowne Plaza Chennai Adyar Park", "Crowne Plaza"],
    "chn-16": ["Madras Square"],
    "chn-18": ["DakshinaChitra", "Dakshinachitra Museum", "Dakshina Chitra"],
    "chn-23": ["Kalakshetra Foundation", "Kalakshetra"],
    "chn-24": ["Connemara Public Library", "Government Museum"],
    "chn-26": ["Marina Beach"],
    "chn-27": ["Elliot's Beach", "Edward Elliot's Beach"],
    "chn-28": ["Broken Bridge"],
    "chn-29": ["Muttukadu Boat House", "Muttukadu Boathouse"],
    "chn-30": ["Covelong Beach", "Kovalam Beach"],
    "chn-31": ["Semmozhi Poonga"],
    "chn-32": ["ITC Grand Chola"],
    "chn-33": ["Taj Fisherman's Cove", "Fisherman's Cove"],
    "chn-35": ["The Accord Metropolitan", "Accord Metropolitan"],
    "cbe-07": ["Valankulam Lake", "Ukkadam Lake", "Periyakulam Lake"],
    "cbe-08": ["Race Course"],
    "cbe-09": ["The Residency Towers", "Residency Towers"],
    "mdu-01": ["Murugan Idli Shop"],
    "mdu-03": ["Gandhi Memorial Museum", "Gandhi Museum"],
    "mdu-04": ["Thirumalai Nayakkar Mahal", "Thirumalai Nayak Palace", "Thirumalai Nayakkar Palace"],
    "cbe-03": ["Gedee Car Museum", "GD Car Museum"],
    "mdu-05": ["Courtyard by Marriott Madurai", "Courtyard Madurai"],
    "mdu-06": ["Famous Jigarthanda"],
    "mdu-07": ["Vandiyur Mariamman Teppakulam", "Mariamman Teppakulam"],
    "mdu-08": ["Eco Park"],
    "mdu-09": ["Courtyard by Marriott Madurai", "Courtyard Madurai"],
    "mdu-10": ["Courtyard by Marriott Madurai", "Courtyard Madurai"],
}

STOP = {"the", "a", "an", "and", "at", "of", "cafe", "café", "restaurant", "hotel", "chennai", "madurai", "coimbatore"}


def km(a: tuple[float, float], b: tuple[float, float]) -> float:
    p = math.pi / 180
    h = math.sin((b[0] - a[0]) * p / 2) ** 2 + math.cos(a[0] * p) * math.cos(b[0] * p) * math.sin((b[1] - a[1]) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def words(text: str) -> set[str]:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    text = text.replace("'s", "s")
    return {w for w in re.findall(r"[a-z0-9]+", text) if w not in STOP}


def name_match(wanted: str, found: str) -> float:
    """Share of the wanted name's words that appear in the found name."""
    want = words(wanted)
    return len(want & words(found)) / len(want) if want else 0.0


def search(client: httpx.Client, query: str, near: tuple[float, float], half: float = SEARCH_BOX_DEG) -> list[dict]:
    lat, lng = near
    box = f"{lng - half},{lat + half},{lng + half},{lat - half}"
    r = client.get(NOMINATIM, params={"q": query, "format": "jsonv2", "limit": 8, "countrycodes": "in",
                                      "accept-language": "en", "namedetails": 1,
                                      "viewbox": box, "bounded": 1})
    r.raise_for_status()
    time.sleep(1.1)  # Nominatim usage policy: max 1 request per second
    return r.json()


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--apply", action="store_true", help="write the fixes to data/venues.json")
    ap.add_argument("--out", help="also write 'id lat lng' lines for the moved venues to this file")
    ap.add_argument("--ids", help="only check these venue ids (comma-separated)")
    ap.add_argument("--box", type=float, default=SEARCH_BOX_DEG, help="search box half-size in degrees")
    ap.add_argument("--min-match", type=float, default=MIN_NAME_MATCH, help="share of name words that must match")
    args = ap.parse_args()

    venues = json.loads(VENUES.read_text(encoding="utf-8"))
    moved, missing, lines = [], [], []
    with httpx.Client(timeout=20, headers=HEADERS) as client:
        only = set(args.ids.split(",")) if args.ids else None
        for v in venues:
            if only and v["id"] not in only:
                continue
            old = (v["lat"], v["lng"])
            base = v["name"].split(" - ")[0].split(" (")[0].strip()
            names = OSM_NAMES.get(v["id"], []) + [base]
            best = None
            for name in dict.fromkeys(names):
                try:
                    hits = search(client, name, old, args.box)
                except httpx.HTTPError as exc:
                    print(f"  ! {v['id']}: {exc}", file=sys.stderr)
                    continue
                for h in hits:
                    # OSM often keeps the main name in Tamil; compare every English-readable name.
                    details = h.get("namedetails") or {}
                    options = [h.get("name") or "", h.get("display_name", "").split(",")[0],
                               details.get("name:en", ""), details.get("name", ""), details.get("alt_name", ""),
                               details.get("official_name", "")]
                    label, score = max(((o, name_match(name, o)) for o in options if o), key=lambda x: x[1], default=("", 0.0))
                    if score < args.min_match:
                        continue
                    pos = (float(h["lat"]), float(h["lon"]))
                    rank = (score, -km(old, pos))
                    if best is None or rank > best[0]:
                        best = (rank, pos, label)
                if best:
                    break
            if not best:
                missing.append(v)
                print(f"?  {v['id']:7} {v['name']}: no confident match")
                continue
            _, pos, label = best
            d = km(old, pos)
            if d * 1000 > MOVE_IF_OVER_M:
                moved.append(v["id"])
                lines.append(f"{v['id']} {pos[0]:.5f} {pos[1]:.5f} {d * 1000:.0f} {label}")
                print(f"-> {v['id']:7} {v['name']}: moved {d * 1000:.0f} m to '{label}'")
                if args.apply:
                    v["lat"], v["lng"] = round(pos[0], 5), round(pos[1], 5)
            else:
                print(f"ok {v['id']:7} {v['name']} (within {d * 1000:.0f} m)")

    print(f"\n{len(moved)} moved, {len(missing)} not matched, {len(venues) - len(moved) - len(missing)} already right.")
    if missing:
        print("Check these by hand:")
        for v in missing:
            print(f"  - {v['id']} {v['name']} ({v['area']})")
    if args.out:
        Path(args.out).write_text("\n".join(lines) + "\n", encoding="utf-8")
    if args.apply and moved:
        VENUES.write_text(json.dumps(venues, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"Wrote {VENUES.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
