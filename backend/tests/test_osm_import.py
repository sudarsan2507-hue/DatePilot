"""OpenStreetMap places -> planner venues (no network)."""
import json

from app.models.schema import Venue
from app.services import planner
from app.services.osm_import import osm_element_to_venue, osm_elements_to_venues, parse_opening_hours

LOCALITIES = planner.TAMIL_NADU_LOCATIONS["chennai"]


def test_hours_every_day_and_24_7():
    assert parse_opening_hours("10:00-22:00")["sunday"] == "10:00-22:00"
    assert parse_opening_hours("24/7")["monday"] == "00:00-23:59"


def test_hours_day_ranges_off_and_split_shifts():
    h = parse_opening_hours("Mo-Fr 12:00-15:00,19:00-23:00; Sa,Su 11:00-24:00; We off")
    assert h["monday"] == "12:00-15:00,19:00-23:00"
    assert h["wednesday"] == "closed"
    assert h["sunday"] == "11:00-23:59"


def test_hours_wrapping_range_and_unlisted_days_closed():
    h = parse_opening_hours("Fr-Mo 18:00-23:00")
    assert h["saturday"] == "18:00-23:00" and h["monday"] == "18:00-23:00"
    assert h["tuesday"] == "closed"


def test_unclear_hours_are_rejected_not_guessed():
    for bad in ("sunrise-sunset", "Mo-Fr 09:00+", "by appointment", "", "Mo-Su off"):
        assert parse_opening_hours(bad) is None


def _el(tags, **kw):
    return {"type": "node", "id": kw.get("id", 1), "lat": 13.03, "lon": 80.25, "tags": tags}


def test_restaurant_needs_real_hours():
    assert osm_element_to_venue(_el({"amenity": "restaurant", "name": "No Hours"}), "Chennai", LOCALITIES) is None


def test_restaurant_maps_to_a_valid_unverified_venue():
    v = osm_element_to_venue(_el({
        "amenity": "restaurant", "name": "Test Mess", "cuisine": "south_indian;vegetarian",
        "opening_hours": "Mo-Su 19:00-23:00",
    }), "Chennai", LOCALITIES)
    venue = Venue.model_validate(v)
    assert venue.type == "dinner"
    assert venue.verified is False and venue.cost_estimated is True
    assert venue.veg_friendly is True
    assert "south-indian" in venue.cuisine_tags
    assert venue.area  # nearest known locality


def test_veg_only_when_osm_says_so():
    v = osm_element_to_venue(_el({"amenity": "cafe", "name": "Brew", "opening_hours": "08:00-22:00"}), "Chennai", LOCALITIES)
    assert v["veg_friendly"] is False


def test_beach_without_hours_gets_flagged_daylight_hours():
    v = osm_element_to_venue(_el({"natural": "beach", "name": "Quiet Beach"}), "Chennai", LOCALITIES)
    assert v["type"] == "sunset" and v["indoor"] is False
    assert v["hours_estimated"] is True and v["avg_cost_for_two"] == 0


def test_dedupe_against_curated_names_and_cap_per_slot():
    els = [_el({"amenity": "cafe", "name": f"Cafe {i}", "opening_hours": "08:00-22:00"}, id=i) for i in range(10)]
    els.append(_el({"amenity": "cafe", "name": "Amethyst Café", "opening_hours": "08:00-22:00"}, id=99))
    out = osm_elements_to_venues(els, "Chennai", LOCALITIES, skip_names={"Amethyst Cafe"}, per_slot=5)
    assert len(out) == 5
    assert all("Amethyst" not in v["name"] for v in out)


def test_planner_merges_osm_file_and_ranks_it_lower(tmp_path, monkeypatch):
    osm = osm_element_to_venue(_el({"amenity": "cafe", "name": "Fresh Find", "opening_hours": "08:00-22:00"}), "Chennai", LOCALITIES)
    path = tmp_path / "venues_osm.json"
    path.write_text(json.dumps([osm]), encoding="utf-8")
    monkeypatch.setattr(planner, "OSM_VENUES_PATH", path)

    venues = planner.load_venues()
    found = [v for v in venues if v.name == "Fresh Find"]
    assert found and found[0].verified is False

    same = found[0].model_copy(update={"verified": True})
    assert planner.score_venue(found[0], {}, found[0].type) < planner.score_venue(same, {}, same.type)

    monkeypatch.setenv("OSM_VENUES", "off")
    assert not any(v.name == "Fresh Find" for v in planner.load_venues())


def test_why_picked_never_quotes_a_rating_for_unverified_places():
    from app.models.schema import PlannedStop
    from app.services.writer import _template_why
    v = Venue.model_validate(osm_element_to_venue(_el({"amenity": "cafe", "name": "Brew", "opening_hours": "08:00-22:00"}), "Chennai", LOCALITIES))
    stop = PlannedStop(slot="cafe", venue=v, arrival_time="16:00", departure_time="16:45", cost=500,
                       travel_from_prev_min=6, distance_from_prev_km=1.2)
    text = _template_why(stop, [], [])
    assert "rated" not in text and "3.8" not in text
