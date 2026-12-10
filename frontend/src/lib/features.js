/** Feature flags, set at build time (frontend/.env or the shell). */

// Instagram export and screenshot uploads. Off unless VITE_ENABLE_UPLOADS=true
// (the backend checks ENABLE_UPLOADS as well).
export const ENABLE_UPLOADS = import.meta.env.VITE_ENABLE_UPLOADS === 'true';

// "See partner's side" shortcut: opens Partner B's private answers on Partner A's
// device. Handy for a one-device demo, but it breaks privacy, so it is off unless
// VITE_DEMO_MODE=true.
export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true';
