"""Turn OpenStreetMap places into planner venues.

Curated venues are checked by hand. OSM venues fill the gaps: they are real
places with real opening hours, but prices are estimated and nobody has
checked them, so each one is marked `verified=False` and ranks below curated
venues. Pure functions only; the network call lives in scripts/import_osm_venues.py.
"""
from __future__ import annotations

import math
import re
import zlib
from typing import Any, Optional

DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
OSM_DAYS = {"mo": 0, "tu": 1, "we": 2, "th": 3, "fr": 4, "sa": 5, "su": 6}

# Rough cost for two (INR) when OSM has no price. Shown as "about" in the app.
EST_COST = {"cafe": 500, "ice_cream": 300, "lunch": 800, "dinner": 1200,
            "museum": 200, "gallery": 0, "arts_centre": 200, "park": 0, "beach": 0, "viewpoint": 0}
DURATION = {"lunch": 70, "activity": 75, "cafe": 45, "sunset": 40, "dinner": 75}

# Parks and beaches rarely list hours. These are daylight guesses, flagged in the app.
OPEN_SPACE_HOURS = {"park": "06:00-20:00", "beach": "05:00-21:00", "viewpoint": "05:00-21:00"}


# ── opening_hours ────────────────────────────────────────────────────────────

def _time(value: str) -> Optional[str]:
    m = re.fullmatch(r"(\d{1,2}):(\d{2})", value.strip())
    if not m:
        return None
    hour, minute = int(m.group(1)), int(m.group(2))
    if hour == 24 and minute == 0:
        return "23:59"
    if hour > 23 or minute > 59:
        return None
    return f"{hour:02d}:{minute:02d}"


def _day_set(spec: str) -> Optional[set[int]]:
    days: set[int] = set()
    for part in spec.split(","):
        part = part.strip().lower()
        if "-" in part:
            a, b = (p.strip()[:2] for p in part.split("-", 1))
            if a not in OSM_DAYS or b not in OSM_DAYS:
                return None
            i = OSM_DAYS[a]
            while True:  # ranges can wrap, e.g. Fr-Mo
                days.add(i)
                if i == OSM_DAYS[b]:
                    break
                i = (i + 1) % 7
        elif part[:2] in OSM_DAYS and len(part) == 2:
            days.add(OSM_DAYS[part[:2]])
        else:
            return None
    return days


def parse_opening_hours(value: str) -> Optional[dict[str, str]]:
    """Parse the common forms of OSM opening_hours into {"monday": "10:00-22:00", ...}.

    Handles "24/7", "10:00-22:00", "Mo-Fr 09:00-18:00; Sa,Su 10:00-20:00",
    split shifts ("12:00-15:00,19:00-23:00") and "off". Returns None for
    anything else, so a venue with unclear hours is left out rather than guessed.
    """
    if not value:
        return None
    text = value.strip()
    if text == "24/7":
        return {d: "00:00-23:59" for d in DAYS}
    hours: dict[int, Optional[str]] = {}
    for rule in [r.strip() for r in text.split(";") if r.strip()]:
        if rule.lower().startswith("ph"):
            continue  # public holidays: the planner has no holiday calendar
        m = re.fullmatch(r"(?:([A-Za-z,\- ]+?)\s+)?(off|closed|[\d:,\- ]+)", rule, re.I)
        if not m:
            return None
        day_spec, times = m.group(1), m.group(2).strip()
        days = _day_set(day_spec) if day_spec else set(range(7))
        if days is None:
            return None
        if times.lower() in ("off", "closed"):
            for d in days:
                hours[d] = None
            continue
        shifts = []
        for shift in times.split(","):
            if "-" not in shift:
                return None
            a, b = (_time(x) for x in shift.split("-", 1))
            if not a or not b:
                return None
            shifts.append(f"{a}-{b}")
        for d in days:
            hours[d] = ",".join(shifts)
    if not hours:
        return None
    result = {DAYS[d]: (hours.get(d) or "closed") for d in range(7)}
    if all(v == "closed" for v in result.values()):
        return None
    return result


def _open_at(hours: dict[str, str], hhmm: str) -> bool:
    """True if any day is open at hhmm (same-day shifts only, good enough for slot choice)."""
    for shifts in hours.values():
        for shift in shifts.split(","):
            if "-" not in shift:
                continue
            a, b = shift.split("-")
            if a <= hhmm <= b:
                return True
    return False


# ── tags ─────────────────────────────────────────────────────────────────────

def _cuisines(tags: dict[str, str]) -> list[str]:
    raw = tags.get("cuisine", "")
    out = []
    for part in raw.replace(",", ";").split(";"):
        tag = part.strip().lower().replace("_", "-").replace(" ", "-")
        if tag and tag not in out:
            out.append(tag)
    return out[:6]


def _veg(tags: dict[str, str], cuisines: list[str]) -> bool:
    # Only when OSM says so: a wrong "veg friendly" breaks a hard constraint.
    return tags.get("diet:vegetarian") in ("yes", "only") or "vegetarian" in cuisines


def _kind(tags: dict[str, str]) -> Optional[str]:
    if tags.get("amenity") in ("restaurant", "cafe", "ice_cream", "arts_centre"):
        return tags["amenity"]
    if tags.get("tourism") in ("museum", "gallery", "viewpoint"):
        return tags["tourism"]
    if tags.get("leisure") in ("park", "garden"):
        return "park"
    if tags.get("natural") == "beach":
        return "beach"
    return None


def nearest_area(lat: float, lng: float, localities: dict[str, tuple[float, float]]) -> str:
    best, best_d = "", math.inf
    for name, (la, ln) in localities.items():
        d = (la - lat) ** 2 + (ln - lng) ** 2
        if d < best_d:
            best, best_d = name, d
    return best.title() if best else ""


def _norm_name(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def osm_element_to_venue(element: dict[str, Any], city: str,
                         localities: dict[str, tuple[float, float]]) -> Optional[dict[str, Any]]:
    """One Overpass element -> one venue dict, or None if it can't be planned safely."""
    tags = element.get("tags") or {}
    name = (tags.get("name:en") or tags.get("name") or "").strip()
    kind = _kind(tags)
    centre = element.get("center") or {}
    lat = element.get("lat", centre.get("lat"))
    lng = element.get("lon", centre.get("lon"))
    if not name or not kind or lat is None or lng is None:
        return None

    hours = parse_opening_hours(tags.get("opening_hours", ""))
    hours_estimated = False
    if hours is None:
        if kind not in OPEN_SPACE_HOURS:
            return None  # a restaurant or museum with unknown hours can't pass the hours check
        hours = {d: OPEN_SPACE_HOURS[kind] for d in DAYS}
        hours_estimated = True

    cuisines = _cuisines(tags)
    vibes: list[str] = []
    indoor = True
    if kind in ("cafe", "ice_cream"):
        slot = "cafe"
        vibes = ["cozy", "casual"]
        if kind == "ice_cream":
            cuisines = cuisines or ["desserts"]
        cost = EST_COST[kind]
    elif kind == "restaurant":
        lunch_ok, dinner_ok = _open_at(hours, "13:00"), _open_at(hours, "20:00")
        if not (lunch_ok or dinner_ok):
            return None
        if lunch_ok and dinner_ok:  # spread both-shift places evenly, the same way every run
            slot = "dinner" if zlib.crc32(name.encode()) % 2 else "lunch"
        else:
            slot = "lunch" if lunch_ok else "dinner"
        vibes = ["local", "casual"]
        cost = EST_COST[slot]
    elif kind in ("museum", "gallery", "arts_centre"):
        slot = "activity"
        vibes = {"museum": ["museum", "culture", "history"],
                 "gallery": ["artsy", "creative", "culture"],
                 "arts_centre": ["artsy", "creative", "cultural"]}[kind]
        cost = EST_COST[kind]
    elif kind == "park":
        slot = "activity"
        vibes = ["green", "walk", "outdoors", "garden", "peaceful"]
        indoor = False
        cost = 0
    else:  # beach, viewpoint
        slot = "sunset"
        vibes = ["beach", "seaside", "sunset", "breezy", "outdoors"] if kind == "beach" else ["scenic", "sunset", "outdoors"]
        indoor = False
        cost = 0

    if tags.get("outdoor_seating") == "yes" and "outdoors" not in vibes:
        vibes.append("outdoors")

    osm_type = element.get("type", "node")
    osm_id = element.get("id", 0)
    area = (tags.get("addr:suburb") or tags.get("addr:neighbourhood") or "").strip().title() \
        or nearest_area(lat, lng, localities)
    return {
        "id": f"osm-{city[:3].lower()}-{osm_type[0]}{osm_id}",
        "name": name[:80],
        "type": slot,
        "city": city,
        "area": area or city,
        "lat": round(float(lat), 5),
        "lng": round(float(lng), 5),
        "avg_cost_for_two": cost,
        "typical_duration_min": DURATION[slot],
        "open_hours": hours,
        "cuisine_tags": cuisines,
        "vibe_tags": vibes,
        "veg_friendly": _veg(tags, cuisines),
        "indoor": indoor,
        "rating": 3.8,
        "source_url": f"https://www.openstreetmap.org/{osm_type}/{osm_id}",
        "last_verified": "",
        "verified": False,
        "source": "openstreetmap",
        "cost_estimated": cost > 0,
        "hours_estimated": hours_estimated,
    }


def osm_elements_to_venues(elements: list[dict[str, Any]], city: str,
                           localities: dict[str, tuple[float, float]],
                           skip_names: set[str] = frozenset(),
                           per_slot: int = 40) -> list[dict[str, Any]]:
    """Map, de-duplicate (by name, and against curated names), and cap per slot.

    Places with more detail in OSM (cuisine, website, hours) come first, since
    those are more likely to be open and real.
    """
    def detail(el):
        t = el.get("tags") or {}
        return sum(k in t for k in ("cuisine", "website", "phone", "opening_hours", "diet:vegetarian", "addr:street"))

    seen = {_norm_name(n) for n in skip_names}
    counts: dict[str, int] = {}
    venues = []
    for el in sorted(elements, key=detail, reverse=True):
        venue = osm_element_to_venue(el, city, localities)
        if not venue:
            continue
        key = _norm_name(venue["name"])
        if key in seen or counts.get(venue["type"], 0) >= per_slot:
            continue
        seen.add(key)
        counts[venue["type"]] = counts.get(venue["type"], 0) + 1
        venues.append(venue)
    return venues


def overpass_query(lat: float, lng: float, radius_m: int = 15000) -> str:
    around = f"(around:{radius_m},{lat},{lng})"
    return f"""[out:json][timeout:60];
(
  nwr["amenity"~"^(restaurant|cafe|ice_cream|arts_centre)$"]["name"]{around};
  nwr["tourism"~"^(museum|gallery|viewpoint)$"]["name"]{around};
  nwr["leisure"~"^(park|garden)$"]["name"]{around};
  nwr["natural"="beach"]["name"]{around};
);
out center tags;"""
