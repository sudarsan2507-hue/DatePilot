import React, { useCallback, useEffect, useRef, useState } from 'react';

/*
 * Full-screen intro that plays over the page (the app keeps loading underneath).
 *
 * Drawn in code, not a video file, so it's sharp at any screen size and shape (wide
 * laptops included), loads instantly and matches the site's copy.
 *
 * Story, about 3.6 s: the sun rises over the arches; two dots (the two of you) set off
 * from opposite sides along their own roads and meet under the sun; a marigold glow;
 * the scene settles into the logo and "Plan a date you'll both enjoy".
 *
 * Skip: the Skip button, a click/tap anywhere, or Esc.
 * Reduced motion: a still logo for 1 second.
 */

const SCENE_MS = 3600;
const STILL_MS = 1000;
const FADE_MS = 450;

function LogoMark({ animated }) {
  return (
    <div className={`relative flex flex-col items-center text-center ${animated ? 'intro-logo' : ''}`}>
      <span className="brand-mark !h-20 !w-20 !text-5xl" aria-hidden="true">d.</span>
      <p className="mt-5 font-serif text-4xl tracking-tight text-ink md:text-5xl">DatePilot</p>
      <p className={`mt-2 text-base text-ink-2 md:text-lg ${animated ? 'intro-tagline' : ''}`}>
        Plan a date you&rsquo;ll both enjoy
      </p>
    </div>
  );
}

/** The road each partner takes, as % of the screen (same curves the dots follow in CSS). */
const ROADS = [
  { cls: 'intro-road-l', color: '#8f4935', pts: [[-2, 74], [18, 74], [26, 62], [50, 58]] },
  { cls: 'intro-road-r', color: '#5f6b52', pts: [[102, 70], [82, 70], [74, 62], [50, 58]] },
];

function Scene() {
  // Roads are drawn in real pixels so the line reveals smoothly and stays crisp.
  const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const h = typeof window !== 'undefined' ? window.innerHeight : 800;
  const px = ([x, y]) => `${((x / 100) * w).toFixed(1)} ${((y / 100) * h).toFixed(1)}`;
  return (
    <div className="intro-scene absolute inset-0 overflow-hidden" aria-hidden="true">
      <div className="intro-sky absolute inset-0" />
      <div className="intro-sun absolute left-1/2 top-[44%] h-[34vmin] w-[34vmin] rounded-full" />
      <div className="intro-arch intro-arch-l absolute" />
      <div className="intro-arch intro-arch-r absolute" />

      {/* Roads: drawn on a stretched grid; strokes stay crisp at any size */}
      <svg className="absolute inset-0 h-full w-full" viewBox={`0 0 ${w} ${h}`}>
        {ROADS.map((r) => (
          <path
            key={r.cls}
            d={`M ${px(r.pts[0])} C ${px(r.pts[1])}, ${px(r.pts[2])}, ${px(r.pts[3])}`}
            className={`intro-road ${r.cls}`}
            pathLength="1"
            fill="none"
            stroke={r.color}
            strokeWidth="3"
            strokeLinecap="round"
          />
        ))}
      </svg>

      {/* The two of you; their paths follow the roads above */}
      <span className="intro-dot intro-dot-l absolute" />
      <span className="intro-dot intro-dot-r absolute" />
      <span className="intro-meet absolute left-1/2 top-[58%]" />

      <div className="intro-wash absolute inset-0 bg-cream" />
    </div>
  );
}

export default function IntroOverlay({ onDone }) {
  const reducedMotion = typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [leaving, setLeaving] = useState(false);
  const doneRef = useRef(false);
  const skipRef = useRef(null);

  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    if (reducedMotion) {
      onDone();
      return;
    }
    setLeaving(true);
    window.setTimeout(onDone, FADE_MS);
  }, [onDone, reducedMotion]);

  useEffect(() => {
    const id = window.setTimeout(finish, reducedMotion ? STILL_MS : SCENE_MS);
    return () => window.clearTimeout(id);
  }, [finish, reducedMotion]);

  // Esc skips; focus the Skip button for keyboard users.
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') finish(); };
    window.addEventListener('keydown', onKey);
    skipRef.current?.focus({ preventScroll: true });
    return () => window.removeEventListener('keydown', onKey);
  }, [finish]);

  return (
    <div
      className={`fixed inset-0 z-[70] flex cursor-pointer items-center justify-center overflow-hidden bg-cream transition-opacity ease-out ${
        leaving ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
      style={{ transitionDuration: `${FADE_MS}ms` }}
      onClick={finish}
      role="dialog"
      aria-label="DatePilot intro"
    >
      {!reducedMotion && <Scene />}
      <div className={reducedMotion ? '' : 'intro-brand'}>
        <LogoMark animated={!reducedMotion} />
      </div>

      <button
        ref={skipRef}
        type="button"
        onClick={(e) => { e.stopPropagation(); finish(); }}
        className="dp-btn-quiet absolute right-4 top-4 z-10 text-sm md:right-6 md:top-6"
      >
        Skip
      </button>
    </div>
  );
}
