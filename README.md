# DatePilot

**Plan a date you'll both enjoy.**

**Live:** [datepilot-drab.vercel.app](https://datepilot-drab.vercel.app) · API: [datepilot-api.vercel.app/docs](https://datepilot-api.vercel.app/docs)

Each partner says what they like, privately. DatePilot keeps only what you share and builds a
real day out around it: within your budget, at places that are open when you arrive, with
short drives between stops. Plain Python checks every rule; no AI guesses at prices or hours.

Now planning in **Chennai, Coimbatore and Madurai**.

## How it works

1. **Answer privately.** Each of you answers a few questions on your own phone. Neither of you
   sees the other's answers.
2. **Keep what you share.** DatePilot finds the overlap: the food, feel and activities you both
   like.
3. **Get three plans.** A planner builds three days that pass every check: budget, opening
   hours, dietary needs, drive time and your time window. Each stop has a backup, and a rain
   plan swaps outdoor stops for indoor ones.

In a hurry? Plan on your own: pick a city, a budget and a feel, and get a plan in seconds.

## Features

- Three plans per date, with a route map, navigation and "add to calendar"
- Swap any stop; the plan re-checks itself
- Rain plan, live weather and road routes (free public services, no API keys)
- Book a table on District, Swiggy Dineout or Google Maps
- "Our dates": save plans and rate them afterwards, kept on your phone only
- Installs to your home screen and opens offline (PWA)
- Hand-checked venues, plus real places from OpenStreetMap marked as unchecked

## Tech

- **Frontend:** React 19, Vite, Tailwind CSS, Leaflet
- **Backend:** FastAPI, SQLModel (SQLite), a deterministic beam-search planner in `backend/app/services/planner.py`
- **Optional text model:** off by default (`TEXT_MODEL=none`). Set it to `ollama` or `cloud` for warmer wording; planning never depends on it.
- **Hosting:** Vercel (frontend and API)

## Keyless live data

DatePilot optionally enriches a generated plan with free public services:

- OSRM provides live driving distance/time per itinerary leg (`/plan/{token}/routes/{plan_index}`), with the deterministic Haversine estimate as fallback.
- Open-Meteo provides the selected city’s forecast and rain signal (`/live/weather`).
- OpenStreetMap Overpass provides nearby discovery suggestions (`/live/nearby`).

These integrations require no API keys and use short timeouts so a provider outage never blocks planning.

## Check venue locations

```powershell
Set-Location backend
python scripts/fix_venue_locations.py          # report
python scripts/fix_venue_locations.py --apply  # fix positions in data/venues.json
```

Looks up every hand-picked venue on OpenStreetMap and moves any that are more than 150 m off.
Venues it can't find are listed so they can be checked by hand.

## More venues from OpenStreetMap

The hand-checked list in `backend/data/venues.json` is small. To add real places from
OpenStreetMap, run:

```powershell
Set-Location backend
python scripts/import_osm_venues.py
```

This writes `backend/data/venues_osm.json` (up to 40 places per slot type per city). The
planner uses these as extra options, with care:

- Restaurants, cafés and museums are only added if OpenStreetMap lists their opening hours.
- Parks and beaches without hours get daylight hours, and the plan says so.
- Prices are typical prices for that kind of place, shown as "about ₹…".
- Places are marked "From OpenStreetMap. Not checked by us yet", rank below hand-checked
  venues, and never get a made-up rating.
- Veg-friendly only when OpenStreetMap says so.

Run it before you deploy and commit the file, or let the Render build run it on every deploy
(`--soft`, so a slow Overpass server never breaks the build). Set `OSM_VENUES=off` to plan from the hand-checked list only.

## Booking, saved dates and the app

- **Book a table:** lunch, café and dinner stops link to the place on District, Swiggy
  Dineout and Google Maps. DatePilot only links out; no booking or payment happens here.
- **Our dates:** save a plan, then rate it afterwards. Saved dates stay in that browser
  (localStorage); nothing is sent to the server.
- **Install:** the site is a PWA (`manifest.webmanifest`, `sw.js`), so it installs to the home
  screen and opens offline. API calls are never cached.

## Run locally

Backend (Python 3.11):

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
Set-Location backend
uvicorn app.main:app --reload
```

Frontend, in another terminal:

```powershell
Set-Location frontend
npm ci
npm run dev
```

The frontend defaults to `http://localhost:8000`. To use another API, set `VITE_API_URL` before building. Copy `backend/.env.example` to `backend/.env` to configure Ollama or a hosted OpenAI-compatible open-weight endpoint.

## Verify

```powershell
.\.venv\Scripts\python.exe -m pytest backend\tests -q
Set-Location frontend
npm run build
```

## Deploy on Vercel

DatePilot runs as two Vercel projects from this one repo. Every push to `main` redeploys both.

| Project | Root directory | Framework | Environment variables |
|---|---|---|---|
| `datepilot-api` | `backend` | FastAPI | `TEXT_MODEL=none` |
| `datepilot` | `frontend` | Vite | `VITE_API_URL=https://datepilot-api.vercel.app` |

- **Database:** connect a free Neon Postgres to `datepilot-api` (Vercel dashboard → Storage →
  Create Database → Neon). Vercel adds `POSTGRES_URL` / `DATABASE_URL`, and the API uses it
  automatically, so "plan together" invite links work across requests. Without it the API falls
  back to SQLite in `/tmp`, where invite links can lose their session.
- Set `CORS_ORIGINS` on the API to the frontend URL to accept calls from your site only.
- The "See partner's side" shortcut, which shows Partner B's private answers on Partner A's
  device, is hidden by default. Set `VITE_DEMO_MODE=true` on the frontend for a one-device demo.

### Or on Render

The root `render.yaml` creates both services on Render and imports OpenStreetMap venues on each
deploy. The free Render disk resets on restart, so SQLite data can be lost.
[Deploy the Blueprint on Render](https://dashboard.render.com/blueprint/new?repo=https://github.com/sudarsan2507-hue/DatePilot)

## Privacy

- No Instagram login or scraping.
- Only user-uploaded exports and screenshots are accepted.
- Raw upload bytes are not written to disk and are discarded after extraction.
- Taste Cards are stored only after review and confirmation.
- Dietary signals become constraints only when present in the confirmed card.
- The delete action removes that partner's confirmed Taste Card and feedback.
