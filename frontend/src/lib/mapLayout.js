/**
 * Map layout helpers, in screen pixels.
 *
 * spreadPins: pins closer than `minGap` are fanned out around their shared centre,
 * so every number stays readable. Each pin keeps a link to its true spot.
 *
 * placeLabels: "most open space" placement. Each label tries 8 spots around its pin
 * and takes the one with the least overlap with other labels, pins, the route and the
 * map edge. Labels in crowded areas choose first, so the quiet ones fill what's left.
 */

export function spreadPins(points, minGap = 28) {
  const n = points.length;
  const group = points.map((_, i) => i);
  const find = (i) => (group[i] === i ? i : (group[i] = find(group[i])));
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if (Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y) < minGap) group[find(i)] = find(j);
    }
  }
  const clusters = new Map();
  points.forEach((_, i) => {
    const root = find(i);
    if (!clusters.has(root)) clusters.set(root, []);
    clusters.get(root).push(i);
  });

  const out = points.map((p) => ({ x: p.x, y: p.y, moved: false }));
  clusters.forEach((members) => {
    if (members.length < 2) return;
    const cx = members.reduce((s, i) => s + points[i].x, 0) / members.length;
    const cy = members.reduce((s, i) => s + points[i].y, 0) / members.length;
    // Ring just big enough that neighbours on it are minGap apart.
    const r = Math.max(minGap * 0.9, (minGap * members.length) / (2 * Math.PI));
    // Keep the original order around the ring (by angle from the centre), starting at the top.
    const ordered = [...members].sort((a, b) => (
      Math.atan2(points[a].y - cy, points[a].x - cx) - Math.atan2(points[b].y - cy, points[b].x - cx)
    ));
    ordered.forEach((i, k) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * k) / members.length;
      out[i] = { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle), moved: true };
    });
  });
  return out;
}

const overlap = (a, b) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};

/** Eight spots around a pin, nearest-reading first (right, left, above, below, then corners). */
function candidates(l, gap = 20) {
  const { x, y, w, h } = l;
  return [
    { x: x + gap, y: y - h / 2, pref: 0 },
    { x: x - gap - w, y: y - h / 2, pref: 1 },
    { x: x - w / 2, y: y - gap - h, pref: 2 },
    { x: x - w / 2, y: y + gap, pref: 3 },
    { x: x + gap * 0.7, y: y - gap * 0.7 - h, pref: 4 },
    { x: x + gap * 0.7, y: y + gap * 0.7, pref: 4 },
    { x: x - gap * 0.7 - w, y: y - gap * 0.7 - h, pref: 4 },
    { x: x - gap * 0.7 - w, y: y + gap * 0.7, pref: 4 },
  ].map((c) => ({ ...c, w, h }));
}

export function placeLabels(labels, obstacles, routePoints, width, height) {
  // Crowded labels pick first: count neighbours within 120px.
  const order = labels
    .map((l, i) => ({ i, crowd: labels.filter((m) => Math.hypot(m.x - l.x, m.y - l.y) < 120).length }))
    .sort((a, b) => b.crowd - a.crowd)
    .map((o) => o.i);

  const taken = [];
  const result = Array.from({ length: labels.length });
  order.forEach((i) => {
    let best = null;
    candidates(labels[i]).forEach((c) => {
      let cost = c.pref * 4;
      taken.forEach((t) => { cost += overlap(c, t) * 3; });
      obstacles.forEach((o) => { cost += overlap(c, o) * 2; });
      // Route points under the label: the line should stay visible.
      routePoints.forEach((p) => {
        if (p.x > c.x && p.x < c.x + c.w && p.y > c.y && p.y < c.y + c.h) cost += 40;
      });
      // Off the map edge is the worst place to be.
      const out = Math.max(0, 8 - c.x) + Math.max(0, c.x + c.w - (width - 8))
        + Math.max(0, 8 - c.y) + Math.max(0, c.y + c.h - (height - 8));
      cost += out * 60;
      if (!best || cost < best.cost) best = { ...c, cost };
    });
    taken.push(best);
    result[i] = best;
  });
  return result;
}
