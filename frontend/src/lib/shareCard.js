/**
 * A shareable picture of a plan (1080 x 1350, the portrait size WhatsApp and Instagram
 * stories use): a sketch of the route, the stops with times, and the total.
 * Drawn on a canvas in the browser, so nothing is uploaded anywhere.
 */
const W = 1080;
const H = 1350;
const C = {
  cream: '#f4f0e8', paper: '#fffdf9', ink: '#2b211c', ink2: '#4f4038', ink3: '#6f5f54',
  line: '#ded5c8', accent: '#8f4935', sage: '#7f8a70', marigold: '#e9a23b',
};
const SLOT = { lunch: 'Lunch', activity: 'Activity', cafe: 'Café', sunset: 'Sunset', dinner: 'Dinner' };
const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = '"Avenir Next", "Segoe UI", system-ui, sans-serif';

function prettyDate(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
}

function fit(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}

/** Route sketch: stops placed by their real positions, scaled into the box. */
function drawRoute(ctx, stops, box) {
  const pts = stops.map((s) => [s.venue.lat, s.venue.lng]).filter(([a, b]) => a || b);
  if (pts.length === 0) return;
  const lats = pts.map((p) => p[0]);
  const lngs = pts.map((p) => p[1]);
  const [minLa, maxLa, minLn, maxLn] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const span = Math.max(maxLa - minLa, (maxLn - minLn) * Math.cos((minLa * Math.PI) / 180), 0.004);
  const pad = 70;
  const scale = Math.min(box.w - pad * 2, box.h - pad * 2) / span;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const midLa = (minLa + maxLa) / 2;
  const midLn = (minLn + maxLn) / 2;
  const xy = ([la, ln]) => [cx + (ln - midLn) * Math.cos((midLa * Math.PI) / 180) * scale, cy - (la - midLa) * scale];
  const screen = pts.map(xy);

  // soft rounded panel
  ctx.fillStyle = '#efe6d8';
  roundRect(ctx, box.x, box.y, box.w, box.h, 36);
  ctx.fill();

  // gentle curves between stops
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [color, width] of [[C.paper, 18], [C.accent, 7]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    screen.forEach(([x, y], i) => {
      if (i === 0) { ctx.moveTo(x, y); return; }
      const [px, py] = screen[i - 1];
      const mx = (px + x) / 2 - (y - py) * 0.18;
      const my = (py + y) / 2 + (x - px) * 0.18;
      ctx.quadraticCurveTo(mx, my, x, y);
    });
    ctx.stroke();
  }
  screen.forEach(([x, y], i) => {
    ctx.fillStyle = C.accent;
    ctx.strokeStyle = C.paper;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(x, y, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = C.paper;
    ctx.font = `600 30px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), x, y + 1);
  });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function drawShareCard({ stops, date, total, surprise = false }) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const city = stops[0]?.venue.city || 'Chennai';

  ctx.fillStyle = C.cream;
  ctx.fillRect(0, 0, W, H);

  // Heading
  ctx.fillStyle = C.ink3;
  ctx.font = `400 34px ${SANS}`;
  ctx.fillText([prettyDate(date), city].filter(Boolean).join(', '), 80, 120);
  ctx.fillStyle = C.ink;
  ctx.font = `400 84px ${SERIF}`;
  ctx.fillText('Our date', 80, 210);

  // Route sketch (names hidden in surprise mode, positions too: they'd give it away)
  const mapBox = { x: 80, y: 260, w: W - 160, h: 440 };
  if (surprise) {
    ctx.fillStyle = '#efe6d8';
    roundRect(ctx, mapBox.x, mapBox.y, mapBox.w, mapBox.h, 36);
    ctx.fill();
    ctx.fillStyle = C.ink2;
    ctx.font = `italic 400 52px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.fillText('It’s a surprise', W / 2, mapBox.y + mapBox.h / 2 + 16);
    ctx.textAlign = 'left';
  } else {
    drawRoute(ctx, stops, mapBox);
  }

  // Stops
  let y = 790;
  const rowH = Math.min(96, (H - 200 - y) / Math.max(stops.length, 1));
  stops.forEach((s, i) => {
    ctx.fillStyle = C.ink3;
    ctx.font = `500 32px ${SANS}`;
    ctx.fillText(s.arrival_time, 80, y + 36);
    ctx.fillStyle = C.accent;
    ctx.beginPath();
    ctx.arc(224, y + 25, 9, 0, Math.PI * 2);
    ctx.fill();
    if (i < stops.length - 1) {
      ctx.strokeStyle = C.line;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(224, y + 40);
      ctx.lineTo(224, y + rowH + 10);
      ctx.stroke();
    }
    ctx.fillStyle = C.ink;
    ctx.font = `400 42px ${SERIF}`;
    const name = surprise ? SLOT[s.slot] || 'Stop' : s.venue.name;
    ctx.fillText(fit(ctx, name, W - 80 - 260), 260, y + 38);
    ctx.fillStyle = C.ink3;
    ctx.font = `400 28px ${SANS}`;
    ctx.fillText(surprise ? 'Revealed on the day' : `${SLOT[s.slot] || s.slot}, ${s.venue.area}`, 260, y + 76);
    y += rowH;
  });

  // Footer
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(80, H - 150);
  ctx.lineTo(W - 80, H - 150);
  ctx.stroke();
  ctx.fillStyle = C.ink;
  ctx.font = `400 46px ${SERIF}`;
  ctx.fillText(`₹${Number(total || 0).toLocaleString('en-IN')} for two`, 80, H - 78);
  ctx.fillStyle = C.ink3;
  ctx.font = `400 28px ${SANS}`;
  ctx.textAlign = 'right';
  ctx.fillText('Planned with DatePilot', W - 80, H - 88);
  ctx.textAlign = 'left';

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

/** Share the picture (phone share sheet) or download it (computers). Returns 'shared' | 'downloaded' | 'cancelled'. */
export async function shareCard(plan, date, surprise) {
  const blob = await drawShareCard({ stops: plan.stops, date, total: plan.total_cost, surprise });
  if (!blob) return 'cancelled';
  const file = new File([blob], 'our-date.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Our date', text: 'Planned with DatePilot' });
      return 'shared';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'our-date.png';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return 'downloaded';
}
