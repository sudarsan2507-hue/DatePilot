/**
 * "Our dates": a list of saved days, kept in this browser only (localStorage).
 * Nothing goes to the server. Storage can be missing or full, so every call is guarded.
 */
const KEY = 'dp-our-dates';
const MAX = 60;

export function loadDates() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function write(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
    window.dispatchEvent(new Event('dp-dates-changed'));
    return true;
  } catch {
    return false;
  }
}

/** A stable id for one plan on one day, so saving twice doesn't make two entries. */
export function planKey(plan, date) {
  return `${date || 'undated'}:${(plan?.stops || []).map((s) => s.venue.id).join('|')}`;
}

export function isSaved(key) {
  return loadDates().some((d) => d.id === key);
}

export function saveDate(plan, date) {
  const stops = plan?.stops || [];
  if (!stops.length) return false;
  const id = planKey(plan, date);
  const entry = {
    id,
    savedAt: new Date().toISOString(),
    date: date || new Date().toISOString().slice(0, 10),
    city: stops[0].venue.city || 'Chennai',
    total: plan.total_cost || 0,
    stops: stops.map((s) => ({ slot: s.slot, name: s.venue.name, area: s.venue.area, time: s.arrival_time })),
    rating: 0,
    note: '',
  };
  return write([entry, ...loadDates().filter((d) => d.id !== id)]);
}

export function updateDate(id, patch) {
  return write(loadDates().map((d) => (d.id === id ? { ...d, ...patch } : d)));
}

export function removeDate(id) {
  return write(loadDates().filter((d) => d.id !== id));
}
