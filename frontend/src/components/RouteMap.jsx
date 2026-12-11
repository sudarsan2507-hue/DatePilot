import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { placeLabels, spreadPins } from '../lib/mapLayout';

const ACCENT = '#8f4935';

/** Short label text: "2 · Writer's Café". */
const labelText = (i, name) => `${i + 1} · ${name.length > 24 ? `${name.slice(0, 23)}…` : name}`;

/** A gentle arc between two points, so straight-line estimates don't cross each other. */
function arc(a, b, bend = 0.12) {
  const [la1, ln1] = a;
  const [la2, ln2] = b;
  const mid = [(la1 + la2) / 2 - (ln2 - ln1) * bend, (ln1 + ln2) / 2 + (la2 - la1) * bend];
  const pts = [];
  for (let t = 0; t <= 1.0001; t += 0.1) {
    const u = 1 - t;
    pts.push([u * u * la1 + 2 * u * t * mid[0] + t * t * la2, u * u * ln1 + 2 * u * t * mid[1] + t * t * ln2]);
  }
  return pts;
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Rough length of a path in metres, to pace the traveller. */
function pathLength(path) {
  let m = 0;
  for (let i = 1; i < path.length; i += 1) {
    const [a, b] = [path[i - 1], path[i]];
    const k = Math.cos(((a[0] + b[0]) / 2) * (Math.PI / 180));
    m += Math.hypot(b[0] - a[0], (b[1] - a[1]) * k) * 111_320;
  }
  return m;
}

/** The point a fraction t along a path, plus the path up to it. */
function along(path, t) {
  if (t <= 0) return { at: path[0], done: [path[0]] };
  if (t >= 1) return { at: path[path.length - 1], done: path };
  const seg = [];
  let total = 0;
  for (let i = 1; i < path.length; i += 1) {
    const d = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
    seg.push(d);
    total += d;
  }
  let want = total * t;
  for (let i = 0; i < seg.length; i += 1) {
    if (want <= seg[i]) {
      const f = seg[i] ? want / seg[i] : 0;
      const a = path[i];
      const b = path[i + 1];
      const at = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      return { at, done: [...path.slice(0, i + 1), at] };
    }
    want -= seg[i];
  }
  return { at: path[path.length - 1], done: path };
}

/**
 * Map of the day: numbered stops, the start and the route.
 * When a plan opens, a traveller drives the route: the roads show faintly first, fill in
 * behind it, and each stop appears as it's reached (one leg per stop, so every plan
 * plays its own journey). "Replay route" plays it again.
 * Pins that sit on top of each other are fanned out (with a thin line to the true spot),
 * and each name label goes to whichever side of its pin has the most open space.
 */
const RouteMap = forwardRef(function RouteMap({ stops, routes, onStopReached, onPinClick }, ref) {
  const containerRef = useRef(null);
  // Kept in a ref so a new callback from the parent doesn't restart the journey.
  const reachedRef = useRef(onStopReached);
  reachedRef.current = onStopReached;
  const pinClickRef = useRef(onPinClick);
  pinClickRef.current = onPinClick;
  // Lets the stop list fly the map to a stop: ref.current.focus(index).
  const apiRef = useRef({ focus: () => {} });
  useImperativeHandle(ref, () => ({ focus: (i) => apiRef.current.focus(i) }), []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;

    const map = L.map(el, { scrollWheelZoom: false, zoomControl: false, attributionControl: true, zoomSnap: 0.25 });
    L.control.zoom({ position: 'topright' }).addTo(map);
    map.attributionControl.setPrefix(false);
    // CARTO Positron: a quiet, low-detail basemap so the route and stops stand out.
    L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
      maxZoom: 19,
      subdomains: 'abcd',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
      className: 'map-tiles',
    }).addTo(map);

    const bounds = [];
    const routeLatLngs = [];

    // Route: a pale casing under the line reads cleanly over streets. Each leg has a faint
    // "road ahead" line and a solid "travelled" line that the journey fills in.
    const legs = (routes?.legs || []).filter((leg) => leg.path?.length);
    const legLines = legs.map((leg) => {
      const path = leg.is_road || leg.path.length > 2 ? leg.path : arc(leg.path[0], leg.path[leg.path.length - 1]);
      const style = { lineCap: 'round', lineJoin: 'round', smoothFactor: 1.5, interactive: false };
      L.polyline(path, { ...style, color: '#fffdf9', weight: 8, opacity: 0.9 }).addTo(map);
      L.polyline(path, { ...style, color: ACCENT, weight: 3, opacity: 0.22, dashArray: leg.is_road ? null : '1 7' }).addTo(map);
      const travelled = L.polyline([], {
        ...style,
        color: ACCENT,
        weight: leg.is_road ? 4 : 3,
        opacity: leg.is_road ? 0.92 : 0.75,
        dashArray: leg.is_road ? null : '1 7',
      }).addTo(map);
      routeLatLngs.push(path);
      bounds.push(...path);
      return { path, travelled, metres: pathLength(path) };
    });

    const start = routes?.start;
    if (start) {
      L.marker([start.lat, start.lng], {
        icon: L.divIcon({ className: '', html: '<span class="map-start" aria-hidden="true"></span>', iconSize: [16, 16], iconAnchor: [8, 8] }),
        title: `Start: ${start.label}`,
        keyboard: false,
      }).bindTooltip(`Start · ${start.label}`).addTo(map);
      bounds.push([start.lat, start.lng]);
    }

    const placed = stops
      .map((stop, i) => ({ stop, i, latlng: [stop.venue.lat, stop.venue.lng] }))
      .filter((p) => p.latlng[0] || p.latlng[1]);
    placed.forEach((p) => bounds.push(p.latlng));

    // Which stops have been reached so far (all of them when there's nothing to animate).
    const animate = legLines.length > 0 && legLines.length === stops.length && !reducedMotion();
    let reached = animate ? -1 : stops.length - 1;
    let arriving = -1;

    // Pins, leader lines and labels are redrawn whenever the zoom changes.
    const overlay = L.layerGroup().addTo(map);

    let pins = {};
    const draw = () => {
      overlay.clearLayers();
      pins = {};
      const size = map.getSize();
      const truePts = placed.map((p) => map.latLngToContainerPoint(p.latlng));
      const shown = spreadPins(truePts.map((pt) => ({ x: pt.x, y: pt.y })), 28);

      placed.forEach((p, k) => {
        const at = shown[k];
        const latlng = map.containerPointToLatLng([at.x, at.y]);
        if (at.moved) {
          L.polyline([p.latlng, latlng], { color: '#2b211c', weight: 1, opacity: 0.5, interactive: false }).addTo(overlay);
          L.circleMarker(p.latlng, { radius: 3, color: '#2b211c', weight: 1, fillColor: '#fffdf9', fillOpacity: 1, interactive: false }).addTo(overlay);
        }
        const state = p.i > reached ? ' is-waiting' : p.i === arriving ? ' is-arriving' : '';
        const pin = L.marker(latlng, {
          icon: L.divIcon({ className: '', html: `<span class="map-pin${state}">${p.i + 1}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] }),
          title: `${p.stop.venue.name}: show in the list`,
          riseOnHover: true,
        }).bindTooltip(`${p.i + 1}. ${p.stop.venue.name} · ${p.stop.arrival_time}`).addTo(overlay);
        pin.on('click', () => pinClickRef.current?.(p.i));
        pins[p.i] = pin;
      });

      // Everything a label should keep clear of: other pins, the start, the route.
      const obstacles = shown.map((s) => ({ x: s.x - 16, y: s.y - 16, w: 32, h: 32 }));
      // The zoom buttons (top right) and the credits line (bottom right).
      obstacles.push({ x: size.x - 62, y: 0, w: 62, h: 110 }, { x: size.x - 190, y: size.y - 22, w: 190, h: 22 });
      if (start) {
        const sp = map.latLngToContainerPoint([start.lat, start.lng]);
        obstacles.push({ x: sp.x - 10, y: sp.y - 10, w: 20, h: 20 });
      }
      const routePts = routeLatLngs.flatMap((path) => path.map((ll) => map.latLngToContainerPoint(ll)));
      const labels = placed.map((p, k) => ({
        x: shown[k].x,
        y: shown[k].y,
        // Narrow maps (phones) get shorter labels so each one fits beside its pin.
        w: Math.min(190, size.x * 0.4, labelText(p.i, p.stop.venue.name).length * 6.6 + 18),
        h: 24,
      }));
      const spots = placeLabels(labels, obstacles, routePts, size.x, size.y);

      // Labels are markers anchored to their pin, so they move with the map when it pans.
      placed.forEach((p, k) => {
        const s = spots[k];
        const pinLatLng = map.containerPointToLatLng([shown[k].x, shown[k].y]);
        const tag = document.createElement('span');
        tag.className = `map-label${p.i > reached ? ' is-waiting' : p.i === arriving ? ' is-arriving' : ''}`;
        tag.textContent = labelText(p.i, p.stop.venue.name);
        tag.style.width = `${labels[k].w}px`;
        L.marker(pinLatLng, {
          icon: L.divIcon({
            className: '',
            html: tag.outerHTML,
            iconSize: [labels[k].w, labels[k].h],
            iconAnchor: [Math.round(shown[k].x - s.x), Math.round(shown[k].y - s.y)],
          }),
          interactive: false,
          keyboard: false,
          zIndexOffset: -100,
        }).addTo(overlay);
      });
    };

    if (bounds.length) {
      // Fill the box: tight padding, but enough room at the edges for pins and labels.
      map.fitBounds(L.latLngBounds(bounds), { paddingTopLeft: [36, 36], paddingBottomRight: [72, 40], maxZoom: 16 });
    } else {
      map.setView([13.0336, 80.252], 12);
    }
    draw();
    map.on('zoomend resize', draw);

    // From the stop list: fly to the stop and show its name.
    apiRef.current.focus = (i) => {
      const p = placed.find((q) => q.i === i);
      if (!p) return;
      const zoom = Math.max(map.getZoom(), 15);
      map.flyTo(p.latlng, zoom, { duration: reducedMotion() ? 0 : 0.8 });
      map.once('moveend', () => pins[i]?.openTooltip());
    };

    // ── The journey ──────────────────────────────────────────────
    let frame = 0;
    let stopped = false;
    const traveller = L.marker(legLines[0]?.path[0] || [0, 0], {
      icon: L.divIcon({ className: '', html: '<span class="map-traveller"></span>', iconSize: [18, 18], iconAnchor: [9, 9] }),
      interactive: false,
      keyboard: false,
      zIndexOffset: 1000,
    });

    const finish = () => {
      legLines.forEach((l) => l.travelled.setLatLngs(l.path));
      traveller.remove();
      reached = stops.length - 1;
      arriving = -1;
      draw();
    };

    const play = () => {
      cancelAnimationFrame(frame);
      stopped = false;
      reached = -1;
      arriving = -1;
      legLines.forEach((l) => l.travelled.setLatLngs([]));
      draw();
      traveller.setLatLng(legLines[0].path[0]).addTo(map);
      // Pace by distance, but keep every leg readable and the whole trip short.
      const raw = legLines.map((l) => Math.min(2200, Math.max(700, l.metres / 6)));
      const scale = Math.min(1, 6500 / raw.reduce((a, b) => a + b, 0));
      const durations = raw.map((d) => d * scale);
      const PAUSE = 380; // a beat at each stop
      let leg = 0;
      let legStart = performance.now() + 250;

      const tick = (now) => {
        if (stopped) return;
        const t = Math.max(0, Math.min(1, (now - legStart) / durations[leg]));
        const { at, done } = along(legLines[leg].path, easeInOut(t));
        legLines[leg].travelled.setLatLngs(done);
        traveller.setLatLng(at);
        if (t >= 1) {
          reached = leg;
          arriving = leg;
          draw();
          reachedRef.current?.(leg);
          leg += 1;
          if (leg >= legLines.length) {
            setTimeout(() => { if (!stopped) { traveller.remove(); arriving = -1; draw(); } }, 700);
            return;
          }
          legStart = now + PAUSE;
        }
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };

    let seen = null;
    if (animate) {
      L.Control.Replay = L.Control.extend({
        onAdd() {
          const btn = L.DomUtil.create('button', 'map-replay');
          btn.type = 'button';
          btn.textContent = 'Replay route';
          L.DomEvent.disableClickPropagation(btn);
          L.DomEvent.on(btn, 'click', play);
          return btn;
        },
      });
      new L.Control.Replay({ position: 'bottomleft' }).addTo(map);
      // Start once the map is on screen, so nobody misses it below the fold.
      seen = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          seen.disconnect();
          play();
        }
      }, { threshold: 0.4 });
      seen.observe(el);
    } else {
      finish();
    }

    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      seen?.disconnect();
      map.off();
      map.remove();
    };
  }, [stops, routes]);

  return (
    <div
      ref={containerRef}
      className="isolate relative h-72 w-full overflow-hidden rounded-xl border border-line md:h-96"
      role="img"
      aria-label={`Map of the route: ${stops.map((s, i) => `${i + 1}. ${s.venue.name}`).join(', ')}`}
    />
  );
});

export default RouteMap;
