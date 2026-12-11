import React, { useEffect, useRef } from 'react';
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

/**
 * Map of the day: numbered stops, the start and the route.
 * Pins that sit on top of each other are fanned out (with a thin line to the true spot),
 * and each name label goes to whichever side of its pin has the most open space.
 */
export default function RouteMap({ stops, routes }) {
  const containerRef = useRef(null);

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

    // Route: a pale casing under a solid line reads cleanly over streets.
    const legs = routes?.legs || [];
    legs.forEach((leg) => {
      if (!leg.path?.length) return;
      const path = leg.is_road || leg.path.length > 2 ? leg.path : arc(leg.path[0], leg.path[leg.path.length - 1]);
      L.polyline(path, { color: '#fffdf9', weight: 8, opacity: 0.9, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(map);
      L.polyline(path, {
        color: ACCENT,
        weight: leg.is_road ? 4 : 3,
        opacity: leg.is_road ? 0.9 : 0.7,
        lineCap: 'round',
        lineJoin: 'round',
        dashArray: leg.is_road ? null : '1 7',
        smoothFactor: 1.5,
        interactive: false,
      }).addTo(map);
      routeLatLngs.push(path);
      bounds.push(...path);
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

    // Pins, leader lines and labels are redrawn whenever the zoom changes.
    const overlay = L.layerGroup().addTo(map);

    const draw = () => {
      overlay.clearLayers();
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
        L.marker(latlng, {
          icon: L.divIcon({ className: '', html: `<span class="map-pin">${p.i + 1}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] }),
          title: p.stop.venue.name,
          riseOnHover: true,
        }).bindTooltip(`${p.i + 1}. ${p.stop.venue.name} · ${p.stop.arrival_time}`).addTo(overlay);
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
        tag.className = 'map-label';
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

    return () => {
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
}
