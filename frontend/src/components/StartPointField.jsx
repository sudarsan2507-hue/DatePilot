import React, { useState } from 'react';
import { LocateFixed, X } from 'lucide-react';
import { CITY_AREAS } from '../lib/places';

const EXACT = /@\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/;
export const isExactStart = (value) => EXACT.test(value || '');
/** "My location @13.04,80.23" -> "My location". */
export const startLabel = (value) => (value || '').replace(EXACT, '').trim() || 'Your start point';

/**
 * Where the day starts: a neighbourhood from the list, or "Use my location" (the
 * browser asks first). Exact spots are sent as "My location @lat,lng"; the planner
 * checks they're in or near the chosen city.
 */
export default function StartPointField({ id, city, value, onChange, extraOptions = [] }) {
  const [status, setStatus] = useState('');
  const exact = isExactStart(value);

  const locate = () => {
    if (!('geolocation' in navigator)) {
      setStatus('This browser can’t share your location. Pick an area instead.');
      return;
    }
    setStatus('Finding you…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        onChange(`My location @${latitude.toFixed(5)},${longitude.toFixed(5)}`);
        setStatus(accuracy > 1500 ? 'Found you roughly. Pick an area if this looks wrong.' : '');
      },
      (err) => {
        setStatus(err.code === err.PERMISSION_DENIED
          ? 'Location is off for this site. Pick an area instead.'
          : 'Couldn’t find your location. Pick an area instead.');
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 300_000 },
    );
  };

  return (
    <div>
      <label htmlFor={id} className="dp-label">Starting from</label>
      {exact ? (
        <div className="dp-field flex items-center justify-between gap-2" id={id}>
          <span className="flex min-w-0 items-center gap-2">
            <LocateFixed size={16} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden="true" />
            <span className="truncate">My location</span>
          </span>
          <button type="button" onClick={() => onChange(extraOptions[0] || CITY_AREAS[city][0])} className="-mr-2 grid h-9 w-9 place-items-center rounded-full text-ink-3 hover:bg-well hover:text-ink" aria-label="Use an area instead">
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      ) : (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="dp-field">
          {extraOptions.map((a) => <option key={a} value={a}>{a}</option>)}
          {CITY_AREAS[city].map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
      )}
      {!exact && (
        <button type="button" onClick={locate} className="mt-1.5 inline-flex min-h-9 items-center gap-1.5 text-sm text-ink-2 underline-offset-2 hover:text-ink hover:underline">
          <LocateFixed size={15} strokeWidth={1.5} aria-hidden="true" />
          Use my location
        </button>
      )}
      {status && <p className="mt-1 text-xs text-ink-3" role="status">{status}</p>}
    </div>
  );
}
