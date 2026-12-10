import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import Sheet from './Sheet';
import { bookingLinks } from '../lib/booking';

/** Where to book a table for one stop. We only link out; no booking or payment happens here. */
export default function BookTableSheet({ stop, onClose }) {
  const { venue } = stop;
  const links = bookingLinks(venue);
  return (
    <Sheet eyebrow={`${stop.arrival_time} · ${venue.area}`} title={`Book a table at ${venue.name}`} onClose={onClose}>
      <p className="text-sm leading-relaxed text-ink-2">
        Book for {stop.arrival_time} on one of these. Each link opens the place on that app or site.
      </p>
      <ul className="mt-4 divide-y divide-line overflow-hidden rounded-lg border border-line">
        {links.map((link, i) => (
          <li key={link.id} className="book-row" style={{ animationDelay: `${60 + i * 50}ms` }}>
            <a
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex min-h-14 items-center justify-between gap-3 bg-paper px-4 py-3 hover:bg-well focus-visible:bg-well"
            >
              <span>
                <span className="block text-base text-ink">{link.label}</span>
                <span className="block text-sm text-ink-3">{link.note}</span>
              </span>
              <ArrowUpRight size={18} strokeWidth={1.5} className="book-arrow shrink-0 text-ink-3 group-hover:text-accent" aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
      {!venue.verified && (
        <p className="mt-4 text-sm text-ink-3">
          We haven&rsquo;t checked this place ourselves, so confirm the hours when you book.
        </p>
      )}
    </Sheet>
  );
}
