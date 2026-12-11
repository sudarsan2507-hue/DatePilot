"""
Deterministic date planner — pure Python, no LLM.
Beam-searches venue combos that satisfy all hard constraints,
scores soft criteria (taste overlap, rating, travel efficiency, variety),
and returns top-3 plans with ranked backup venues and constraint checks.
"""
from __future__ import annotations
import json
import math
import re
import os
import itertools
from functools import lru_cache
from datetime import datetime, timedelta
from pathlib import Path
from typing import Tuple
from app.models.schema import (
    Venue, DatePlan, PlannedStop, TasteCard, SlotType, SessionDB
)

VENUES_PATH = Path(__file__).parent.parent.parent / "data" / "venues.json"
OSM_VENUES_PATH = Path(__file__).parent.parent.parent / "data" / "venues_osm.json"
UNVERIFIED_PENALTY = 1.5  # curated venues win a tie; OSM ones fill gaps
ROAD_FACTOR = 1.4      # haversine × road factor ≈ urban road distance
AVG_SPEED_KMH = 24.0   # conservative Tamil Nadu city traffic estimate

TAMIL_NADU_LOCATIONS: dict[str, dict[str, tuple[float, float]]] = {
    "chennai": {
        "alwarpet": (13.0336, 80.2520), "adyar": (13.0033, 80.2552),
        "besant nagar": (12.9998, 80.2700), "mylapore": (13.0331, 80.2687),
        "nungambakkam": (13.0617, 80.2415), "t. nagar": (13.0418, 80.2341),
        "anna nagar": (13.0850, 80.2101), "egmore": (13.0732, 80.2609),
        "guindy": (13.0075, 80.2206), "velachery": (12.9759, 80.2212),
        "ecr / neelankarai": (12.9463, 80.2561),
        "muttukadu / kovalam": (12.8069, 80.2482), "marina beach": (13.0500, 80.2824),
    },
    "coimbatore": {
        "r.s. puram": (11.0084, 76.9504), "gandhipuram": (11.0183, 76.9674),
        "peelamedu": (11.0255, 77.0065), "race course": (11.0012, 76.9770),
        "saibaba colony": (11.0233, 76.9436), "ukkadam": (10.9925, 76.9629),
    },
    "madurai": {
        "anna nagar": (9.9252, 78.1491), "kk nagar": (9.9344, 78.1404),
        "goripalayam": (9.9384, 78.1327), "mattuthavani": (9.9560, 78.1550),
        "town hall road": (9.9166, 78.1155), "vandiyur": (9.9103, 78.1488),
    },
}

CITY_CENTERS = {
    "chennai": (13.0336, 80.2520),
    "coimbatore": (11.0168, 76.9558),
    "madurai": (9.9252, 78.1198),
}


# A start can be an exact spot: "My location @13.04180,80.23410" (from the browser's
# location or a dropped pin). It must be in or near the chosen city.
_EXACT_START = re.compile(r"@\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$")
MAX_START_FROM_CENTRE_KM = 45


def start_label(area: str) -> str:
    """What to show for a start: "My location @13.04,80.23" -> "My location"."""
    return _EXACT_START.sub("", area).strip() or "Your start point"


def start_coordinates(city: str, area: str) -> tuple[float, float]:
    city_key = city.strip().lower()
    centre = CITY_CENTERS.get(city_key, CITY_CENTERS["chennai"])
    exact = _EXACT_START.search(area)
    if exact:
        spot = (float(exact.group(1)), float(exact.group(2)))
        if haversine_km(spot[0], spot[1], centre[0], centre[1]) <= MAX_START_FROM_CENTRE_KM:
            return spot
        return centre  # too far from the city to plan from; use the centre instead
    return TAMIL_NADU_LOCATIONS.get(city_key, {}).get(area.strip().lower(), centre)

DEFAULT_DURATIONS: dict[SlotType, int] = {
    SlotType.lunch: 70,
    SlotType.activity: 75,
    SlotType.cafe: 45,
    SlotType.sunset: 40,
    SlotType.dinner: 75,
}


# Arrival windows so stops happen at sensible times of day. Tamil Nadu sunset is
# roughly 17:50-18:30 all year, so a sunset walk starts between 17:00 and 18:15.
SLOT_WINDOWS: dict[SlotType, tuple[str, str]] = {
    SlotType.lunch: ("12:00", "14:30"),
    SlotType.sunset: ("17:00", "18:15"),
    SlotType.dinner: ("19:00", "21:30"),
}


@lru_cache(maxsize=256)
def _clock(hhmm: str):
    """Parsed "HH:MM" as a time. The planner checks thousands of combinations, so parse once."""
    return datetime.strptime(hhmm.strip(), "%H:%M").time()


def _mtime(path: Path) -> float:
    try:
        return path.stat().st_mtime
    except OSError:
        return 0.0


@lru_cache(maxsize=4)
def _load_venues_cached(curated_path: str, curated_mtime: float, osm_path: str, osm_mtime: float) -> tuple[Venue, ...]:
    with open(curated_path, encoding="utf-8") as f:
        venues = [Venue.model_validate(v) for v in json.load(f)]
    if osm_mtime:
        with open(osm_path, encoding="utf-8") as f:
            venues += [Venue.model_validate(v) for v in json.load(f)]
    return tuple(venues)


def load_venues() -> list[Venue]:
    """Curated venues, plus OpenStreetMap ones when data/venues_osm.json exists.
    Set OSM_VENUES=off to plan from the curated list only. Cached until a file changes."""
    use_osm = os.getenv("OSM_VENUES", "on").strip().lower() not in ("off", "0", "false", "no")
    osm_mtime = _mtime(OSM_VENUES_PATH) if use_osm else 0.0
    return list(_load_venues_cached(str(VENUES_PATH), _mtime(VENUES_PATH), str(OSM_VENUES_PATH), osm_mtime))


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p = math.pi / 180.0
    a = (
        math.sin((lat2 - lat1) * p / 2) ** 2
        + math.cos(lat1 * p) * math.cos(lat2 * p) * math.sin((lng2 - lng1) * p / 2) ** 2
    )
    return 2.0 * r * math.asin(math.sqrt(max(0.0, min(1.0, a))))


def travel_minutes(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    km = haversine_km(lat1, lng1, lat2, lng2) * ROAD_FACTOR
    return max(6.0, (km / AVG_SPEED_KMH) * 60.0)


def is_open(venue: Venue, day_name: str, hhmm: str, departure_hhmm: str | None = None) -> bool:
    """Check that a visit falls fully inside one opening-hours shift."""
    hours = venue.open_hours.get(day_name.lower())
    if not hours or hours.lower() == "closed":
        return False
    try:
        arrival = datetime.strptime(hhmm, "%H:%M")
        departure = datetime.strptime(departure_hhmm or hhmm, "%H:%M")
        if departure < arrival:
            departure += timedelta(days=1)
        shifts = hours.split(",")
        for shift in shifts:
            shift = shift.strip()
            if not shift or "-" not in shift:
                continue
            open_s, close_s = shift.split("-")
            open_dt = datetime.strptime(open_s.strip(), "%H:%M")
            close_dt = datetime.strptime(close_s.strip(), "%H:%M")
            if close_dt < open_dt:
                close_dt += timedelta(days=1)
                if arrival < open_dt:
                    arrival += timedelta(days=1)
                    departure += timedelta(days=1)
            if open_dt <= arrival and departure <= close_dt:
                return True
        return False
    except Exception:
        return False


def next_open_visit(
    venue: Venue,
    day_name: str,
    earliest_arrival: datetime,
    duration_minutes: int,
    slot: SlotType | None = None,
) -> tuple[datetime, datetime] | None:
    """Return the earliest same-day visit that fits fully within an opening shift
    and, when a slot is given, starts inside that slot's time-of-day window."""
    hours = venue.open_hours.get(day_name.lower())
    if not hours or hours.lower() == "closed":
        return None

    window_start = window_end = None
    if slot in SLOT_WINDOWS:
        start_s, end_s = SLOT_WINDOWS[slot]
        window_start = datetime.combine(earliest_arrival.date(), _clock(start_s))
        window_end = datetime.combine(earliest_arrival.date(), _clock(end_s))
        if earliest_arrival > window_end:
            return None
        earliest_arrival = max(earliest_arrival, window_start)

    for shift in hours.split(","):
        try:
            open_s, close_s = shift.strip().split("-", 1)
            open_time = _clock(open_s)
            close_time = _clock(close_s)
        except ValueError:
            continue
        open_dt = datetime.combine(earliest_arrival.date(), open_time)
        close_dt = datetime.combine(earliest_arrival.date(), close_time)
        if close_dt < open_dt:
            close_dt += timedelta(days=1)
        arrival = max(earliest_arrival, open_dt)
        if window_end is not None and arrival > window_end:
            continue
        departure = arrival + timedelta(minutes=duration_minutes)
        if departure <= close_dt:
            return arrival, departure
    return None


def merge_constraints(a: TasteCard, b: TasteCard) -> dict:
    """Deterministic constraint merge."""
    dietary = sorted(list(set(a.dietary_signals + b.dietary_signals)))
    dislikes = sorted(list(set(a.dislikes + b.dislikes)))
    shared_vibes = [v for v in a.vibes if v in b.vibes]
    shared_cuisines = [c for c in a.cuisines if c in b.cuisines]
    shared_activities = [act for act in a.activities if act in b.activities]

    return {
        "dietary": dietary,
        "dislikes": [d.lower() for d in dislikes],
        "shared_vibes": shared_vibes,
        "shared_cuisines": shared_cuisines,
        "shared_activities": shared_activities,
    }


def score_venue(venue: Venue, constraints: dict, slot: SlotType) -> float:
    """Score individual venue based on rating, preference overlap, and affordability."""
    score = venue.rating * 1.5
    if not venue.verified:
        score -= UNVERIFIED_PENALTY

    vibe_matches = sum(1 for v in constraints.get("shared_vibes", []) if v.lower() in [vt.lower() for vt in venue.vibe_tags])
    score += vibe_matches * 1.2

    cuisine_matches = sum(1 for c in constraints.get("shared_cuisines", []) if c.lower() in [ct.lower() for ct in venue.cuisine_tags])
    score += cuisine_matches * 1.2

    act_matches = sum(1 for a in constraints.get("shared_activities", []) if a.lower() in [vt.lower() for vt in venue.vibe_tags])
    score += act_matches * 0.8

    return score


def _replacement_start(session: SessionDB, plan: DatePlan, stop_index: int, base_date: datetime):
    """Where and when the re-solve starts: after the previous stop, or at the date's start."""
    if stop_index > 0:
        previous = plan.stops[stop_index - 1]
        current_time = datetime.combine(base_date.date(), datetime.strptime(previous.departure_time, "%H:%M").time())
        return current_time, (previous.venue.lat, previous.venue.lng)
    current_time = datetime.combine(base_date.date(), datetime.strptime(session.time_start, "%H:%M").time())
    return current_time, start_coordinates(session.city, session.start_area)


def _reschedule_stop(stop: PlannedStop, venue: Venue, previous_coords, current_time: datetime,
                     day_name: str, session_end: datetime, max_travel_min: int) -> datetime | None:
    """Fit venue into stop after previous_coords/current_time. Returns departure, or None if infeasible."""
    leg = int(round(travel_minutes(previous_coords[0], previous_coords[1], venue.lat, venue.lng)))
    if leg > max_travel_min:
        return None
    earliest_arrival = current_time + timedelta(minutes=leg)
    duration = venue.typical_duration_min or DEFAULT_DURATIONS.get(stop.slot, 60)
    visit = next_open_visit(venue, day_name, earliest_arrival, duration, stop.slot)
    if not visit:
        return None
    arrival, departure = visit
    if departure > session_end:
        return None

    stop.venue = venue
    stop.cost = venue.avg_cost_for_two
    stop.arrival_time = arrival.strftime("%H:%M")
    stop.departure_time = departure.strftime("%H:%M")
    stop.travel_from_prev_min = leg
    stop.distance_from_prev_km = round(
        haversine_km(previous_coords[0], previous_coords[1], venue.lat, venue.lng) * ROAD_FACTOR,
        1,
    )
    return departure


def apply_venue_replacement(
    session: SessionDB,
    plan: DatePlan,
    stop_index: int,
    replacement: Venue,
) -> DatePlan | None:
    """Return a fully revalidated copy with one venue replaced, or None if infeasible."""
    if stop_index < 0 or stop_index >= len(plan.stops):
        return None
    result = plan.model_copy(deep=True)
    target = result.stops[stop_index]
    if replacement.type != target.slot or replacement.id == target.venue.id:
        return None
    if replacement.city.lower() != session.city.lower():
        return None

    budget = min(session.budget_inr, session.budget_b_inr) if session.budget_b_inr else session.budget_inr
    new_total = result.total_cost - target.cost + replacement.avg_cost_for_two
    if new_total > budget:
        return None

    base_date = datetime.strptime(session.date, "%Y-%m-%d")
    day_name = base_date.strftime("%A").lower()
    session_end = datetime.combine(base_date.date(), datetime.strptime(session.time_end, "%H:%M").time())
    current_time, previous_coords = _replacement_start(session, result, stop_index, base_date)

    for index in range(stop_index, len(result.stops)):
        stop = result.stops[index]
        venue = replacement if index == stop_index else stop.venue
        departure = _reschedule_stop(
            stop, venue, previous_coords, current_time, day_name, session_end, session.max_travel_min
        )
        if departure is None:
            return None
        if index == stop_index:
            stop.why_picked = ""
            stop.backup_venue = None
        current_time = departure
        previous_coords = (venue.lat, venue.lng)

    result.total_cost = sum(stop.cost for stop in result.stops)
    result.budget_remaining = budget - result.total_cost
    result.total_travel_min = sum(stop.travel_from_prev_min for stop in result.stops)
    result.constraints_ok = {"budget": True, "hours": True, "travel": True, "dietary": True}
    return result


def pick_three(ranked: list[DatePlan]) -> list[DatePlan]:
    """Best match, the next best different plan, and the cheapest different plan.
    The third is only a "lowest cost" pick when it really costs less than the first two."""
    distinct: list[DatePlan] = []
    seen: set[tuple] = set()
    for plan in ranked:
        key = tuple(sorted(stop.venue.id for stop in plan.stops))
        if key not in seen:
            seen.add(key)
            distinct.append(plan)
    picked = distinct[:2]
    rest = distinct[2:]
    if rest:
        cheapest = min(rest, key=lambda p: p.total_cost)
        if picked and cheapest.total_cost < min(p.total_cost for p in picked):
            picked.append(cheapest)
        else:
            picked.append(rest[0])
    return picked


def _plan_budget(session: SessionDB) -> int:
    """Budget is the lower of the two partners' limits."""
    budget = session.budget_inr
    if session.budget_b_inr and session.budget_b_inr > 0:
        budget = min(budget, session.budget_b_inr)
    return budget


def _is_candidate(v: Venue, s_type: SlotType, indoor_only: bool, dislikes, dietary) -> bool:
    if v.type != s_type:
        return False
    if indoor_only and not v.indoor:
        return False
    tags = [t.lower() for t in v.vibe_tags + v.cuisine_tags]
    if any(d in tags for d in dislikes):
        return False
    if any("veg" in d.lower() for d in dietary) and not v.veg_friendly:
        return False
    return True


def _slot_candidates(venues: list[Venue], requested_slots: list[SlotType], constraints: dict, indoor_only: bool):
    """Per slot: the top 6 candidates for solving, and every candidate for backups."""
    slot_cands: dict[SlotType, list[Venue]] = {}
    slot_all_cands: dict[SlotType, list[Venue]] = {}
    for s in requested_slots:
        cands = [v for v in venues if _is_candidate(v, s, indoor_only, constraints["dislikes"], constraints["dietary"])]
        # Sort candidates: combine raw score with value
        cands.sort(key=lambda v: (score_venue(v, constraints, s), -v.avg_cost_for_two), reverse=True)
        slot_all_cands[s] = cands
        # Keep top 6 candidates per slot to allow broad budget exploration
        slot_cands[s] = cands[:6] if cands else []
    return slot_cands, slot_all_cands


def _build_combo_stops(slots_to_try, combo, session: SessionDB, dt_start: datetime, dt_end: datetime,
                       day_name: str, start_coords, budget: int):
    """Schedule one venue combination. Returns (stops, total_cost, total_travel) or None."""
    stops: list[PlannedStop] = []
    cur_t = dt_start
    total_cost = 0
    total_travel = 0
    prev_coords = start_coords
    for slot, venue in zip(slots_to_try, combo):
        travel_min = travel_minutes(prev_coords[0], prev_coords[1], venue.lat, venue.lng)
        dist_km = haversine_km(prev_coords[0], prev_coords[1], venue.lat, venue.lng) * ROAD_FACTOR
        if travel_min > session.max_travel_min:
            return None

        leg_min = int(round(travel_min))
        earliest_arrival = cur_t + timedelta(minutes=leg_min)
        total_travel += leg_min

        dur = venue.typical_duration_min or DEFAULT_DURATIONS.get(slot, 60)
        visit = next_open_visit(venue, day_name, earliest_arrival, dur, slot)
        if not visit:
            return None
        arrival_t, depart_t = visit
        if depart_t > dt_end:
            return None

        total_cost += venue.avg_cost_for_two
        if total_cost > budget:
            return None

        stops.append(PlannedStop(
            slot=slot,
            venue=venue,
            arrival_time=arrival_t.strftime("%H:%M"),
            departure_time=depart_t.strftime("%H:%M"),
            cost=venue.avg_cost_for_two,
            travel_from_prev_min=int(round(travel_min)),
            distance_from_prev_km=round(dist_km, 1),
            backup_venue=None,
        ))
        cur_t = depart_t
        prev_coords = (venue.lat, venue.lng)
    return stops, total_cost, total_travel


def _plans_with_fewer_stops(requested_slots: list[SlotType], solve_for_slots) -> list[DatePlan]:
    """Order-preserving subsets, largest first, never below a two-stop date."""
    for subset_size in range(len(requested_slots) - 1, 1, -1):
        reduced_plans: list[DatePlan] = []
        for subset in itertools.combinations(requested_slots, subset_size):
            reduced_plans.extend(solve_for_slots(list(subset)))
        if reduced_plans:
            return reduced_plans
    return []


def _plan_rank_score(p: DatePlan, session: SessionDB, constraints: dict, slot_all_cands) -> float:
    """Balance quality ratings + travel efficiency + budget reserve."""
    quality_sum = sum(score_venue(s.venue, constraints, s.slot) for s in p.stops)
    travel_pen = p.total_travel_min * 0.04
    budget_bonus = min(2.5, p.budget_remaining / 800.0)
    food_stops = [s for s in p.stops if s.slot in (SlotType.lunch, SlotType.cafe, SlotType.dinner)]
    primary_cuisines = [s.venue.cuisine_tags[0].lower() for s in food_stops if s.venue.cuisine_tags]
    variety_bonus = len(set(primary_cuisines)) * 0.7
    repetition_penalty = (len(primary_cuisines) - len(set(primary_cuisines))) * 1.2
    flexible_stops = sum(
        1
        for index, stop in enumerate(p.stops)
        if any(
            apply_venue_replacement(session, p, index, candidate)
            for candidate in slot_all_cands.get(stop.slot, [])
            if candidate.id != stop.venue.id
        )
    )
    return quality_sum + budget_bonus + variety_bonus + flexible_stops * 2.0 - repetition_penalty - travel_pen


def _assign_backups(plans: list[DatePlan], session: SessionDB, slot_all_cands) -> None:
    """Backups are real constraint-safe swaps, not merely similar venues."""
    for plan in plans:
        for index, stop in enumerate(plan.stops):
            ranked_alternatives = [v for v in slot_all_cands.get(stop.slot, []) if v.id != stop.venue.id]
            for alternative in ranked_alternatives:
                if apply_venue_replacement(session, plan, index, alternative):
                    stop.backup_venue = alternative
                    break


def plan_date(
    session: SessionDB,
    taste_a: TasteCard,
    taste_b: TasteCard,
    *,
    indoor_only: bool = False,
) -> list[DatePlan]:
    """Generates top viable date plans fitting budget, time, and travel constraints."""
    venues = [v for v in load_venues() if v.city.lower() == session.city.lower()]
    slots_raw = json.loads(session.slots_enabled)
    requested_slots = [SlotType(s) for s in slots_raw]
    budget = _plan_budget(session)
    constraints = merge_constraints(taste_a, taste_b)

    dt_start = datetime.strptime(f"{session.date} {session.time_start}", "%Y-%m-%d %H:%M")
    dt_end = datetime.strptime(f"{session.date} {session.time_end}", "%Y-%m-%d %H:%M")
    if dt_end <= dt_start:
        return []

    day_name = dt_start.strftime("%A").lower()
    slot_cands, slot_all_cands = _slot_candidates(venues, requested_slots, constraints, indoor_only)
    start_coords = start_coordinates(session.city, session.start_area)

    def solve_for_slots(slots_to_try: list[SlotType]) -> list[DatePlan]:
        candidate_lists = [slot_cands.get(s, []) for s in slots_to_try]
        if any(len(c) == 0 for c in candidate_lists):
            return []

        found_plans: list[DatePlan] = []
        for combo in itertools.product(*candidate_lists):
            built = _build_combo_stops(slots_to_try, combo, session, dt_start, dt_end, day_name, start_coords, budget)
            if built is None or len(built[0]) != len(slots_to_try):
                continue
            stops, total_cost, total_travel = built
            found_plans.append(DatePlan(
                stops=stops,
                total_cost=total_cost,
                budget_remaining=budget - total_cost,
                total_travel_min=total_travel,
                constraints_ok={
                    "budget": total_cost <= budget,
                    "hours": True,
                    "travel": True,  # each leg is checked against max_travel_min above
                    "dietary": True,
                },
                matched_vibes=constraints["shared_vibes"],
                matched_cuisines=constraints["shared_cuisines"],
            ))
            if len(found_plans) >= 20:
                break
        return found_plans

    # Try full requested slots first
    plans = solve_for_slots(requested_slots)

    # If the full template is infeasible, exhaustively try smaller order-preserving
    # subsets. Prefer the greatest stop count and never reduce below a real date
    # of two stops. This avoids food-heavy hard-coded fallbacks that can miss a
    # valid activity + sunset or cafe + activity plan on a tight budget.
    if not plans and len(requested_slots) > 2:
        plans = _plans_with_fewer_stops(requested_slots, solve_for_slots)

    plans.sort(key=lambda p: _plan_rank_score(p, session, constraints, slot_all_cands), reverse=True)
    top_plans = pick_three(plans)
    _assign_backups(top_plans, session, slot_all_cands)
    return top_plans


def _indoor_alternatives(stop: PlannedStop, venues: list[Venue], day_name: str) -> list[Venue]:
    """Indoor venues that could replace an outdoor stop, most specific first."""
    others = [v for v in venues if v.indoor and v.id != stop.venue.id]
    cands = [v for v in others if v.type == stop.slot and is_open(v, day_name, stop.arrival_time)]
    if not cands:
        # Check indoor venues of the same slot open anytime during the evening
        cands = [v for v in others if v.type == stop.slot]
    if not cands and stop.slot == SlotType.sunset:
        # If no indoor sunset exists, substitute with cozy indoor cafe or evening activity
        cands = [v for v in others if v.type in (SlotType.cafe, SlotType.activity)]
    return cands


def build_rain_mode_plan(plan: DatePlan, day_name: str) -> Tuple[DatePlan, str]:
    """Produce Plan B (all-indoor swaps) for any outdoor stop in the plan."""
    city = plan.stops[0].venue.city if plan.stops else "Chennai"
    venues = [v for v in load_venues() if v.city.lower() == city.lower()]
    new_stops: list[PlannedStop] = []
    swapped_names: list[str] = []

    for stop in plan.stops:
        if stop.venue.indoor:
            new_stops.append(stop)
            continue
        cands = _indoor_alternatives(stop, venues, day_name)
        if cands:
            cands.sort(key=lambda x: x.rating, reverse=True)
            sub = cands[0]
            swapped = stop.model_copy(deep=True)
            swapped.venue = sub
            swapped.cost = sub.avg_cost_for_two
            swapped.backup_venue = stop.venue
            swapped.why_picked = f"Indoor sanctuary swap: {sub.name} in {sub.area}."
            new_stops.append(swapped)
            swapped_names.append(f"{stop.slot.value} ({sub.name})")
        else:
            new_stops.append(stop)

    new_cost = sum(s.cost for s in new_stops)
    note = (
        f"Rain Protocol: If rain starts in {city}, seamlessly swap: {', '.join(swapped_names)}."
        if swapped_names else "All stops in this plan already have indoor protection."
    )

    rain_plan = plan.model_copy(deep=True)
    rain_plan.stops = new_stops
    rain_plan.total_cost = new_cost
    rain_plan.budget_remaining = max(0, plan.total_cost + plan.budget_remaining - new_cost)
    rain_plan.rain_mode_active = True
    rain_plan.rain_trigger_note = note
    return rain_plan, note
