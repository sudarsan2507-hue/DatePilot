/**
 * Where to book a table. DatePilot doesn't take bookings itself; these links open
 * the place on the apps people in India already book with. District and Swiggy
 * Dineout have no public search link, so we ask Google for the venue's page there.
 */
const BOOKABLE = new Set(['lunch', 'dinner', 'cafe']);

export const canBook = (slot) => BOOKABLE.has(slot);

function placeQuery(venue) {
  return [venue.name, venue.area, venue.city || 'Chennai'].filter(Boolean).join(', ');
}

export function bookingLinks(venue) {
  const q = placeQuery(venue);
  const city = venue.city || 'Chennai';
  return [
    {
      id: 'district',
      label: 'District',
      note: 'Table bookings and dining offers',
      href: `https://www.google.com/search?q=${encodeURIComponent(`${venue.name} ${city} site:district.in`)}`,
    },
    {
      id: 'dineout',
      label: 'Swiggy Dineout',
      note: 'Table bookings and bill discounts',
      href: `https://www.google.com/search?q=${encodeURIComponent(`${venue.name} ${city} Swiggy Dineout`)}`,
    },
    {
      id: 'maps',
      label: 'Google Maps',
      note: 'Phone number, hours and reviews',
      href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`,
    },
  ];
}
