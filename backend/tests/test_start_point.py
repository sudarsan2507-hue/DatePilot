"""Exact start points ("My location @lat,lng") and the optional Postgres URL."""
import importlib

from app.services.planner import CITY_CENTERS, start_coordinates, start_label


def test_exact_start_inside_city_is_used():
    assert start_coordinates("Chennai", "My location @13.04180,80.23410") == (13.0418, 80.2341)


def test_exact_start_far_from_city_falls_back_to_centre():
    # Bengaluru coordinates while planning in Chennai
    assert start_coordinates("Chennai", "My location @12.9716,77.5946") == CITY_CENTERS["chennai"]


def test_named_area_still_works_and_label_hides_coordinates():
    assert start_coordinates("Chennai", "Adyar") != CITY_CENTERS["chennai"]
    assert start_label("My location @13.04180,80.23410") == "My location"
    assert start_label("Alwarpet") == "Alwarpet"


def test_postgres_url_is_used_when_set(monkeypatch):
    import app.db as db
    monkeypatch.setenv("POSTGRES_URL", "postgres://u:p@example.neon.tech/neondb?sslmode=require")
    try:
        reloaded = importlib.reload(db)
        assert reloaded.USING_POSTGRES
        assert reloaded.DATABASE_URL.startswith("postgresql+psycopg://u:p@example.neon.tech/")
    finally:
        monkeypatch.delenv("POSTGRES_URL")
        importlib.reload(db)
