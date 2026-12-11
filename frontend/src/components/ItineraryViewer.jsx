import React, { useEffect, useRef, useState } from 'react';
import { useCountUp } from '../lib/motion';
import { directionsTo, downloadCalendar, fullRouteUrl, shareText } from '../lib/dayTools';
import RouteMap from './RouteMap';
import ReadingAnswers from './motion/ReadingAnswers';
import BookTableSheet from './BookTableSheet';
import SavedPin from './motion/SavedPin';
import { canBook } from '../lib/booking';
import { isSaved, planKey, saveDate } from '../lib/memories';
import { shareCard } from '../lib/shareCard';
import {
  ArrowUpRight, BedDouble, BookmarkPlus, Image as ImageIcon, CalendarPlus, Car, Check, CloudSun, Coffee, MapPin, Navigation,
  Palette, RefreshCw, Share2, Sparkles, Star, Sunset, Ticket, Umbrella, Utensils, Wine, X,
} from 'lucide-react';

const SLOT_ICONS = {
  lunch: Utensils,
  activity: Palette,
  cafe: Coffee,
  sunset: Sunset,
  dinner: Wine,
};

const SLOT_LABELS = {
  lunch: 'Lunch',
  activity: 'Activity',
  cafe: 'Café',
  sunset: 'Sunset walk',
  dinner: 'Dinner',
};

/** Tab names that match the numbers: "Lowest cost" only on the plan that really is cheapest. */
function planLabels(plans) {
  const costs = plans.map((p) => p.total_cost);
  const min = Math.min(...costs);
  const cheapestIdx = costs.filter((c) => c === min).length === 1 ? costs.indexOf(min) : -1;
  return plans.map((_, idx) => {
    if (idx === 0) return 'Best match';
    if (idx === cheapestIdx) return 'Lowest cost';
    return plans.length > 2 && idx === 2 && cheapestIdx !== 1 ? 'Another idea' : 'Alternative';
  });
}

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

function StopPhoto({ venue }) {
  const [failed, setFailed] = useState(false);
  if (!venue.image_url || failed) return null;
  const representative = venue.image_kind === 'representative';
  return (
    <figure className="relative -mx-4 -mt-4 mb-4 overflow-hidden rounded-t-xl md:-mx-5 md:-mt-5">
      <img
        src={venue.image_url}
        alt={representative ? `Representative photo for ${venue.name}` : venue.name}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="photo-in h-44 w-full object-cover md:h-52"
      />
      <figcaption className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-ink/60 to-transparent px-3 pb-2 pt-8 text-xs text-cream">
        <span>{representative ? 'Representative photo' : ''}</span>
        {venue.image_page && (
          <a href={venue.image_page} target="_blank" rel="noopener noreferrer" className="-mb-2 inline-flex min-h-11 items-end pb-2 underline underline-offset-2 hover:text-white">
            Photo: Wikimedia Commons
          </a>
        )}
      </figcaption>
    </figure>
  );
}

export default function ItineraryViewer({
  plans,
  date,
  selectedPlanIndex,
  onSelectPlan,
  onSwapClick,
  onRainToggle,
  onRateClick,
  rainPlanIndex,
  rainTriggerNote,
  liveWeather,
  liveRoutes,
  onWriteText,
  writingText = false,
}) {
  const [showStaySuggestion, setShowStaySuggestion] = useState(false);
  const [shared, setShared] = useState(false);
  const [bookStop, setBookStop] = useState(null);
  const [cardState, setCardState] = useState('');
  const [savedKey, setSavedKey] = useState('');
  const [justSaved, setJustSaved] = useState(false);
  // Map <-> list: a card's "On the map" flies the map there; a pin scrolls to its card.
  const mapRef = useRef(null);
  const mapBoxRef = useRef(null);
  const stopRefs = useRef([]);
  const showOnMap = (i) => {
    const box = mapBoxRef.current?.getBoundingClientRect();
    const visible = box && box.top >= 0 && box.bottom <= window.innerHeight;
    if (!visible) mapBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => mapRef.current?.focus(i), visible ? 0 : 450);
  };
  const showInList = (i) => {
    stopRefs.current[i]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setReachedStop(i);
  };

  // The stop the map's traveller just reached; its card lights up for a moment.
  const [reachedStop, setReachedStop] = useState(-1);
  useEffect(() => {
    if (reachedStop < 0) return undefined;
    const id = setTimeout(() => setReachedStop(-1), 1400);
    return () => clearTimeout(id);
  }, [reachedStop]);

  const activePlan = plans?.[selectedPlanIndex] || plans?.[0];
  const shownTotal = useCountUp(activePlan?.total_cost || 0);
  const shownLeft = useCountUp(activePlan?.budget_remaining || 0);
  const shownDrive = useCountUp(activePlan?.total_travel_min || 0);

  const currentKey = activePlan ? planKey(activePlan, date) : '';
  useEffect(() => {
    setSavedKey(isSaved(currentKey) ? currentKey : '');
    setJustSaved(false);
  }, [currentKey]);

  if (!activePlan) {
    return null;
  }

  const rainModeActive = rainPlanIndex === selectedPlanIndex;
  const stops = activePlan.stops || [];
  const labels = planLabels(plans);
  const city = stops[0]?.venue?.city || 'Tamil Nadu';
  const isSurprise = stops.length > 0 && stops.every((s) => !s.venue.lat && !s.venue.lng);
  const start = liveRoutes?.start;
  const ok = activePlan.constraints_ok || {};
  const checks = [
    ['budget', 'Within budget'],
    ['hours', 'Open at every stop'],
    ['travel', 'Drives within your limit'],
    ['dietary', 'Dietary needs met'],
  ];

  const saved = savedKey === currentKey;
  const anyEstimate = stops.some((s) => s.venue.cost_estimated);
  const handleSave = () => {
    if (saved) return;
    if (saveDate(activePlan, date)) {
      setSavedKey(currentKey);
      setJustSaved(true);
    }
  };

  const handleShareCard = async () => {
    setCardState('making');
    try {
      const result = await shareCard(activePlan, date, isSurprise);
      setCardState(result === 'downloaded' ? 'saved' : '');
      if (result === 'downloaded') window.setTimeout(() => setCardState(''), 2500);
    } catch {
      setCardState('');
    }
  };

  const handleShare = async () => {
    const text = shareText(stops, date, activePlan.total_cost, start);
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Our day out', text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setShared(true);
      setTimeout(() => setShared(false), 2500);
    } catch {
      // share sheet dismissed
    }
  };

  return (
    <div className="dp-screen relative mx-auto max-w-5xl animate-enter">
      {writingText && (
        <ReadingAnswers
          title="Your day"
          chips={stops.map((st) => st.venue.name)}
          lines={['Writing your day', 'Checking every time and price', 'Almost there']}
        />
      )}
      <div className="mb-4">
        <p className="dp-eyebrow">Your day</p>
        <h2 className="mt-2 text-3xl leading-tight md:text-4xl">Three ways to spend it</h2>
      </div>

      {/* Compare the plans side by side; each card is a tab. Swipe on phones. */}
      <div
        role="tablist"
        aria-label="Compare plans"
        className="-mx-4 mb-8 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0"
        onKeyDown={(e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
          e.preventDefault();
          const next = (selectedPlanIndex + (e.key === 'ArrowRight' ? 1 : plans.length - 1)) % plans.length;
          onSelectPlan(next);
          e.currentTarget.querySelectorAll('[role="tab"]')[next]?.focus();
        }}
      >
        {plans.map((plan, idx) => {
          const selected = selectedPlanIndex === idx;
          const minCost = Math.min(...plans.map((p) => p.total_cost));
          const minDrive = Math.min(...plans.map((p) => p.total_travel_min));
          const notes = [
            plans.length > 1 && plan.total_cost === minCost && plans.filter((p) => p.total_cost === minCost).length === 1 && 'Lowest cost',
            plans.length > 1 && plan.total_travel_min === minDrive && plans.filter((p) => p.total_travel_min === minDrive).length === 1 && 'Least driving',
          ].filter(Boolean);
          const surprise = plan.stops.every((st) => !st.venue.lat && !st.venue.lng);
          return (
            <button
              key={idx}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => onSelectPlan(idx)}
              className={`plan-card group relative flex w-[78%] shrink-0 snap-start flex-col rounded-xl border p-4 text-left md:w-auto ${
                selected ? 'border-ink bg-paper shadow-sm' : 'border-line bg-paper/60 hover:border-ink-3'
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className={`text-sm ${selected ? 'text-ink' : 'text-ink-2'}`}>{labels[idx] || `Plan ${idx + 1}`}</span>
                {selected && <span className="h-2 w-2 rounded-full bg-accent" aria-hidden="true" />}
              </span>
              <span className="mt-2 font-serif text-3xl leading-none tabular-nums">{inr(plan.total_cost)}</span>
              <span className="mt-1.5 text-sm text-ink-3">
                {plan.stops.length} stops · {plan.total_travel_min} min driving
              </span>
              <span className="mt-3 line-clamp-2 text-sm leading-snug text-ink-2">
                {surprise ? 'A surprise route' : plan.stops.map((st) => st.venue.name).join(' → ')}
              </span>
              {notes.length > 0 && (
                <span className="mt-3 flex flex-wrap gap-1.5">
                  {notes.map((n) => (
                    <span key={n} className="inline-flex items-center gap-1 rounded-full bg-well px-2 py-0.5 text-xs text-ink-2">
                      <span className="h-1.5 w-1.5 rounded-full bg-marigold" aria-hidden="true" />{n}
                    </span>
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px] lg:items-start">
        {/* Timeline */}
        <div className="space-y-6">
          {activePlan.itinerary_text && (
            <p className="reveal border-l-2 border-accent-soft pl-5 font-serif text-lg italic leading-relaxed text-ink-2">
              {activePlan.itinerary_text}
            </p>
          )}

          {/* Optional, only when the server has a text model on */}
          {onWriteText && !isSurprise && (
            <button
              type="button"
              onClick={onWriteText}
              disabled={writingText}
              className="dp-btn -mt-3 px-0 text-sm text-ink-2 underline underline-offset-4 hover:text-ink disabled:opacity-50"
            >
              <Sparkles size={16} strokeWidth={1.5} aria-hidden="true" />
              {writingText ? 'Writing…' : 'Write it in warmer words'}
            </button>
          )}

          {rainModeActive && (
            <p className="flex gap-3 rounded-lg border border-line bg-well px-4 py-3 text-sm text-ink-2">
              <Umbrella size={18} strokeWidth={1.5} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" />
              <span><span className="text-ink">Rain plan on.</span> {rainTriggerNote || 'Outdoor stops are swapped for indoor ones.'}</span>
            </p>
          )}

          {!isSurprise && (
            <section ref={mapBoxRef} className="reveal dp-card p-4 md:p-5" aria-labelledby="dp-route-title">
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <h3 id="dp-route-title" className="text-xl">Your route</h3>
                <p className="text-sm text-ink-3">
                  {stops.length} stops · {activePlan.total_travel_min} min driving
                </p>
              </div>
              <RouteMap ref={mapRef} key={`${selectedPlanIndex}-${rainModeActive}`} stops={stops} routes={rainModeActive ? null : liveRoutes} onStopReached={setReachedStop} onPinClick={showInList} />
              {!liveRoutes && !rainModeActive && (
                <p className="mt-2 text-xs text-ink-3">Loading road directions…</p>
              )}
              <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
                <a
                  href={fullRouteUrl(stops, start)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="dp-btn-primary col-span-2 text-sm lg:col-span-1"
                >
                  <Navigation size={16} strokeWidth={1.5} aria-hidden="true" />
                  Start navigation
                </a>
                <button type="button" onClick={() => downloadCalendar(stops, date)} className="dp-btn-quiet text-sm" disabled={!date}>
                  <CalendarPlus size={16} strokeWidth={1.5} aria-hidden="true" />
                  Add to calendar
                </button>
                <button type="button" onClick={handleShare} className="dp-btn-quiet text-sm">
                  {shared ? <Check size={16} strokeWidth={1.5} aria-hidden="true" /> : <Share2 size={16} strokeWidth={1.5} aria-hidden="true" />}
                  {shared ? 'Copied' : 'Share link'}
                </button>
                <button type="button" onClick={handleShareCard} disabled={cardState === 'making'} className="dp-btn-quiet col-span-2 text-sm lg:col-span-1">
                  {cardState === 'saved' ? <Check size={16} strokeWidth={1.5} aria-hidden="true" /> : <ImageIcon size={16} strokeWidth={1.5} aria-hidden="true" />}
                  {cardState === 'making' ? 'Making picture…' : cardState === 'saved' ? 'Picture saved' : 'Share as picture'}
                </button>
              </div>
            </section>
          )}

          <ol key={selectedPlanIndex} className="relative space-y-3 pl-5 md:pl-7">
            <span className="timeline-line absolute bottom-6 left-[5px] top-6 w-px bg-accent-soft/40 md:left-[9px]" aria-hidden="true" />
            {stops.map((stop, stopIdx) => {
              const Icon = SLOT_ICONS[stop.slot] || MapPin;
              return (
                <li ref={(el) => { stopRefs.current[stopIdx] = el; }} key={`${stop.slot}-${stop.venue.id}`} className={`reveal dp-card lift relative p-4 md:p-5 ${reachedStop === stopIdx ? 'is-reached' : ''}`}>
                  <span className={`timeline-dot absolute -left-[20px] top-6 h-[11px] w-[11px] rounded-full border-2 border-cream bg-accent-soft md:-left-[24px] ${reachedStop === stopIdx ? 'is-reached' : ''}`} aria-hidden="true" />
                  <StopPhoto venue={stop.venue} />
                  <div className="flex gap-4">
                    <div className="w-14 shrink-0 md:w-16">
                      <p className="font-serif text-xl leading-none">{stop.arrival_time}</p>
                      <p className="mt-1 text-xs text-ink-3">to {stop.departure_time}</p>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 text-xs uppercase tracking-[0.12em] text-ink-3">
                            <Icon size={14} strokeWidth={1.5} aria-hidden="true" />
                            {stopIdx + 1} · {SLOT_LABELS[stop.slot] || stop.slot}
                          </p>
                          <h3 className="mt-1 break-words text-xl leading-snug">{stop.venue.name}</h3>
                          <p className="mt-0.5 text-sm text-ink-3">
                            {stop.venue.area}
                            {stop.travel_from_prev_min > 0 && ` · ${stop.travel_from_prev_min} min drive (${stop.distance_from_prev_km} km)`}
                          </p>
                          {stop.venue.verified === false && (
                            <p className="mt-1.5 text-xs text-ink-3">
                              From{' '}
                              <a href={stop.venue.source_url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink-2">
                                OpenStreetMap
                              </a>
                              . Not checked by us yet{stop.venue.hours_estimated ? ', hours are daylight only' : ''}.
                            </p>
                          )}
                        </div>
                        <p className="shrink-0 text-right font-serif text-lg">
                          {stop.cost > 0 ? `${stop.venue.cost_estimated ? 'about ' : ''}${inr(stop.cost)}` : 'Free'}
                        </p>
                      </div>

                      {stop.why_picked && (
                        <p className="mt-3 text-sm leading-relaxed text-ink-2">{stop.why_picked}</p>
                      )}

                      <div className="mt-4 flex flex-col gap-3 border-t border-line pt-3">
                        <p className="text-sm text-ink-3">
                          {stop.backup_venue
                            ? <>Backup: <span className="text-ink-2">{stop.backup_venue.name}</span></>
                            : 'No backup that fits every limit'}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {!isSurprise && canBook(stop.slot) && (
                            <button type="button" onClick={() => setBookStop(stop)} className="dp-btn-quiet px-3.5 text-sm">
                              <Ticket size={16} strokeWidth={1.5} aria-hidden="true" />
                              Book a table
                            </button>
                          )}
                          {!isSurprise && (
                            <button type="button" onClick={() => showOnMap(stopIdx)} className="dp-btn-quiet px-3.5 text-sm">
                              <MapPin size={16} strokeWidth={1.5} aria-hidden="true" />
                              On the map
                            </button>
                          )}
                          {!isSurprise && (
                            <a
                              href={directionsTo(stop.venue)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="dp-btn-quiet px-3.5 text-sm"
                            >
                              <Navigation size={16} strokeWidth={1.5} aria-hidden="true" />
                              Directions
                            </a>
                          )}
                          {rainModeActive ? (
                            <p className="self-center text-xs text-ink-3">Turn off the rain plan to swap</p>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onSwapClick(selectedPlanIndex, stopIdx)}
                              className="dp-btn-quiet px-3.5 text-sm"
                            >
                              <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
                              Swap stop
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Summary */}
        <aside className="order-first space-y-4 lg:order-none lg:sticky lg:top-24">
          <div className="dp-card p-5">
            <dl className="grid grid-cols-3 gap-3 lg:grid-cols-1 lg:gap-4">
              <div>
                <dt className="text-xs text-ink-3">Total for two</dt>
                <dd className="mt-1 font-serif text-2xl tabular-nums">{inr(shownTotal)}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-3">Left in budget</dt>
                <dd className="mt-1 font-serif text-2xl tabular-nums">{inr(shownLeft)}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-3">Driving</dt>
                <dd className="mt-1 font-serif text-2xl tabular-nums">{shownDrive} min</dd>
              </div>
            </dl>

            <ul className="mt-5 grid gap-2 border-t border-line pt-4 sm:grid-cols-2 lg:grid-cols-1">
              {checks.map(([key, label]) => {
                const passed = ok[key] !== false;
                return (
                  <li key={key} className={`flex items-center gap-2 text-sm ${passed ? 'text-ink-2' : 'text-accent'}`}>
                    {passed
                      ? <Check size={16} strokeWidth={1.5} className="text-sage" aria-hidden="true" />
                      : <X size={16} strokeWidth={1.5} aria-hidden="true" />}
                    {label}
                  </li>
                );
              })}
            </ul>
            {anyEstimate && (
              <p className="mt-3 text-xs leading-relaxed text-ink-3">Stops marked &ldquo;about&rdquo; use a typical price for that kind of place.</p>
            )}
          </div>

          {(liveWeather || liveRoutes) && (
            <div className="dp-card space-y-3 p-5 text-sm text-ink-2">
              {liveWeather && (
                <p className="flex gap-3">
                  <CloudSun size={18} strokeWidth={1.5} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" />
                  <span>
                    {liveWeather.summary}
                    {liveWeather.rain_probability != null && ` Rain chance ${liveWeather.rain_probability}%.`}
                    <span className="mt-0.5 block text-xs text-ink-3">Weather for {liveWeather.city} · {liveWeather.source}</span>
                  </span>
                </p>
              )}
              {liveRoutes && (
                <p className="flex gap-3">
                  <Car size={18} strokeWidth={1.5} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" />
                  <span>
                    Road route checked for {liveRoutes.legs.length} legs.
                    <span className="mt-0.5 block text-xs text-ink-3">{liveRoutes.legs[0]?.source}</span>
                  </span>
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
            <button
              type="button"
              onClick={() => onRainToggle(selectedPlanIndex)}
              aria-pressed={rainModeActive}
              className={`dp-btn border text-sm ${rainModeActive ? 'border-ink bg-well text-ink' : 'border-line bg-paper text-ink-2 hover:border-ink-3'}`}
            >
              <Umbrella size={16} strokeWidth={1.5} aria-hidden="true" />
              {rainModeActive ? 'Rain plan on' : 'Rain plan'}
            </button>
            <button
              type="button"
              onClick={() => setShowStaySuggestion(!showStaySuggestion)}
              aria-expanded={showStaySuggestion}
              className="dp-btn-quiet text-sm"
            >
              <BedDouble size={16} strokeWidth={1.5} aria-hidden="true" />
              Stay nearby
            </button>
            <button
              type="button"
              onClick={handleSave}
              aria-pressed={saved}
              className={`dp-btn relative border text-sm ${saved ? 'border-marigold/70 bg-well text-ink' : 'border-line bg-paper text-ink-2 hover:border-ink-3'}`}
            >
              {saved ? <Check size={16} strokeWidth={1.75} className="text-marigold-deep" aria-hidden="true" /> : <BookmarkPlus size={16} strokeWidth={1.5} aria-hidden="true" />}
              {saved ? 'In our dates' : 'Save to our dates'}
              {justSaved && <SavedPin />}
            </button>
            <button type="button" onClick={onRateClick} className="dp-btn-quiet text-sm">
              <Star size={16} strokeWidth={1.5} aria-hidden="true" />
              Rate this date
            </button>
          </div>

          {showStaySuggestion && (
            <div className="dp-card p-5 text-sm text-ink-2 animate-enter">
              <p className="text-ink">Want to stay the night?</p>
              <p className="mt-1">Browse hotels in {city}. We only link out. No booking or payment happens here.</p>
              <a
                href={`https://www.google.com/travel/hotels/${encodeURIComponent(city)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="dp-btn mt-3 px-0 text-sm text-accent underline underline-offset-4 hover:text-accent-deep"
              >
                See hotels in {city}
                <ArrowUpRight size={16} strokeWidth={1.5} aria-hidden="true" />
              </a>
            </div>
          )}
        </aside>
      </div>
      {bookStop && <BookTableSheet stop={bookStop} onClose={() => setBookStop(null)} />}
    </div>
  );
}
