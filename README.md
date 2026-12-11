# DatePilot / DateOptimizer

**Live demo:** [datepilot-drab.vercel.app](https://datepilot-drab.vercel.app) (frontend and API both on Vercel; API at [datepilot-api.vercel.app](https://datepilot-api.vercel.app/docs))

DatePilot plans a date you'll both enjoy. Each partner answers privately, the app keeps only what you share, and it builds a real, constraint-checked day for two. Partner A chooses a supported city and starting locality; each partner then submits preferences privately, and the application reveals only their overlap. An open-weight model extracts taste and writes explanations, while deterministic Python enforces city boundaries, budget, opening hours, dietary rules, travel limits, and the requested time window.

The India-branded launch dataset currently supports Chennai, Coimbatore, and Madurai. Every venue is tagged by city so plans, backups, swaps, and rain alternatives cannot cross city boundaries. More Indian cities can be added by extending the locality map and curated venue data.

## Keyless live data

DatePilot optionally enriches a generated plan with free public services:

- OSRM provides live driving distance/time per itinerary leg (`/plan/{token}/routes/{plan_index}`), with the deterministic Haversine estimate as fallback.
- Open-Meteo provides the selected city’s forecast and rain signal (`/live/weather`).
- OpenStreetMap Overpass provides nearby discovery suggestions (`/live/nearby`).

These integrations require no API keys and use short timeouts so a provider outage never blocks planning.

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

The Render build runs the import on every deploy (`--soft`, so a slow Overpass server never
breaks the build). Set `OSM_VENUES=off` to plan from the hand-checked list only.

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

## Deploy on Render

The root `render.yaml` creates a FastAPI web service and a Vite static site in Render's Singapore region. The backend starts with `TEXT_MODEL=none`, so it uses the built-in templates and needs no model. To use a hosted Gemma-compatible endpoint, fill in `OPENAI_BASE_URL`, `OPENAI_API_KEY` and `LLM_MODEL` during Blueprint creation and change `TEXT_MODEL` to `cloud`.

The "See partner's side" shortcut, which shows Partner B's private answers on Partner A's device, is hidden by default. Set `VITE_DEMO_MODE=true` on the static site to turn it on for a one-device demo.

The free Render filesystem is ephemeral, so SQLite data can reset after a restart or redeploy. This is acceptable for the hackathon demo; attach a persistent disk and change `DB_PATH` for longer-lived use.

[Deploy the Blueprint on Render](https://dashboard.render.com/blueprint/new?repo=https://github.com/sudarsan2507-hue/DatePilot)

## Privacy

- No Instagram login or scraping.
- Only user-uploaded exports and screenshots are accepted.
- Raw upload bytes are not written to disk and are discarded after extraction.
- Taste Cards are stored only after review and confirmation.
- Dietary signals become constraints only when present in the confirmed card.
- The delete action removes that partner's confirmed Taste Card and feedback.
