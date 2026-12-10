import React, { useEffect, useState } from 'react';
import { ArrowLeft, Plus, Star, Trash2 } from 'lucide-react';
import { loadDates, removeDate, updateDate } from '../lib/memories';
import '../components/motion/motion.css';

const SLOT_LABELS = { lunch: 'Lunch', activity: 'Activity', cafe: 'Café', sunset: 'Sunset', dinner: 'Dinner' };
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

function parts(iso) {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return { day: '', num: '?', month: '' };
  return {
    day: d.toLocaleDateString('en-IN', { weekday: 'short' }),
    num: d.getDate(),
    month: d.toLocaleDateString('en-IN', { month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }),
  };
}

function Stars({ value, onChange, label }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} of 5`}
          onClick={() => onChange(value === n ? 0 : n)}
          className="dp-star grid h-11 w-8 place-items-center sm:w-9 text-ink-3 hover:text-accent"
        >
          <Star size={18} strokeWidth={1.5} className={n <= value ? 'fill-accent-soft text-accent-soft' : ''} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

function Stub({ entry, index, onRate, onRemove }) {
  const { day, num, month } = parts(entry.date);
  const [first, ...rest] = entry.stops;
  return (
    <li className="dp-stub relative flex overflow-hidden rounded-xl border border-line bg-paper" style={{ animationDelay: `${120 + index * 90}ms` }}>
      {/* The stub: the day you went */}
      <div className="relative flex w-[88px] shrink-0 flex-col items-center justify-center bg-well px-2 py-5 text-center md:w-[112px]">
        <span className="text-xs text-ink-3">{day}</span>
        <span className="font-serif text-[44px] leading-none md:text-[52px]">{num}</span>
        <span className="mt-1 text-xs text-ink-3">{month}</span>
        {entry.rating > 0 && (
          <span key={entry.rating} className="dp-stamp absolute -right-3 bottom-3 grid h-11 w-11 place-items-center rounded-full border-[1.5px] border-accent/70 bg-paper/80 font-serif text-sm text-accent" aria-hidden="true">
            {entry.rating}/5
          </span>
        )}
      </div>
      {/* Perforation between stub and ticket */}
      <div className="relative w-0 border-l border-dashed border-line" aria-hidden="true">
        <span className="absolute -left-[9px] -top-[9px] h-[18px] w-[18px] rounded-full border border-line bg-cream" />
        <span className="absolute -bottom-[9px] -left-[9px] h-[18px] w-[18px] rounded-full border border-line bg-cream" />
      </div>
      <div className="min-w-0 flex-1 px-4 py-4 md:px-6">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="truncate text-xl leading-snug">{first ? first.name : 'A day out'}</h3>
          <p className="shrink-0 font-serif text-lg tabular-nums">{inr(entry.total)}</p>
        </div>
        <p className="text-sm text-ink-3">{entry.city}{first?.area ? `, starting in ${first.area}` : ''}</p>
        {rest.length > 0 && (
          <ol className="mt-3 space-y-1 text-sm text-ink-2">
            {rest.map((s) => (
              <li key={`${s.slot}-${s.name}`} className="flex gap-3">
                <span className="w-11 shrink-0 tabular-nums text-ink-3">{s.time}</span>
                <span className="min-w-0 truncate">{s.name} <span className="text-ink-3">· {SLOT_LABELS[s.slot] || s.slot}</span></span>
              </li>
            ))}
          </ol>
        )}
        <div className="-ml-2 mt-3 flex items-center justify-between gap-1 border-t border-line pt-2">
          <Stars value={entry.rating || 0} onChange={(r) => onRate(entry.id, r)} label={`How was ${first?.name || 'this date'}?`} />
          <button type="button" onClick={() => onRemove(entry.id)} aria-label="Remove this date" className="dp-btn shrink-0 px-2 text-sm text-ink-3 hover:text-ink">
            <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden sm:inline">Remove</span>
          </button>
        </div>
      </div>
    </li>
  );
}

/** Saved days, newest first, split into what's coming up and what you've done. */
export default function OurDates({ onPlanNew, onBack }) {
  const [dates, setDates] = useState(loadDates);

  useEffect(() => {
    const sync = () => setDates(loadDates());
    window.addEventListener('dp-dates-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('dp-dates-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const today = new Date().toISOString().slice(0, 10);
  const upcoming = dates.filter((d) => d.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const past = dates.filter((d) => d.date < today).sort((a, b) => b.date.localeCompare(a.date));
  const rate = (id, rating) => updateDate(id, { rating });

  return (
    <div className="mx-auto max-w-2xl animate-enter">
      {onBack && (
        <button type="button" onClick={onBack} className="dp-btn -ml-2 mb-3 px-2 text-sm text-ink-2 hover:text-ink">
          <ArrowLeft size={18} strokeWidth={1.5} aria-hidden="true" />
          Back to your plans
        </button>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-4xl leading-tight md:text-5xl">Our dates</h2>
          <p className="mt-2 text-base text-ink-2">The days you saved, kept on this phone only.</p>
        </div>
        <button type="button" onClick={onPlanNew} className="dp-btn-primary">
          <Plus size={18} strokeWidth={1.5} aria-hidden="true" />
          Plan a new date
        </button>
      </div>

      {dates.length === 0 ? (
        <div className="mt-10 rounded-xl border border-dashed border-line bg-well px-6 py-12 text-center">
          <p className="font-serif text-2xl">Nothing saved yet</p>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-ink-2">
            Plan a day, then tap &ldquo;Save to our dates&rdquo;. It shows up here so you can rate it after.
          </p>
        </div>
      ) : (
        <>
          {upcoming.length > 0 && (
            <section className="mt-10" aria-labelledby="dp-upcoming">
              <h3 id="dp-upcoming" className="mb-4 text-sm text-ink-3">Coming up</h3>
              <ul className="space-y-4">
                {upcoming.map((d, i) => <Stub key={d.id} entry={d} index={i} onRate={rate} onRemove={removeDate} />)}
              </ul>
            </section>
          )}
          {past.length > 0 && (
            <section className="mt-10" aria-labelledby="dp-past">
              <h3 id="dp-past" className="mb-4 text-sm text-ink-3">Been there</h3>
              <ul className="space-y-4">
                {past.map((d, i) => <Stub key={d.id} entry={d} index={upcoming.length + i} onRate={rate} onRemove={removeDate} />)}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
