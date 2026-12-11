import './motion.css'

// Plays once when a plan is saved to "Our dates": a small pin drops onto the button.
export default function SavedPin() {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute -top-3 right-3">
      <svg width="18" height="24" viewBox="0 0 18 24" fill="none" className="dp-pin overflow-visible">
        <ellipse cx="9" cy="22" rx="6" ry="1.6" stroke="#b26f10" strokeWidth="1.2" className="dp-pin-ring" />
        <path d="M9 21 C 9 21, 2 13.5, 2 8.5 A 7 7 0 0 1 16 8.5 C 16 13.5, 9 21, 9 21 Z" fill="#e9a23b" stroke="#b26f10" strokeWidth="1" />
        <circle cx="9" cy="8.5" r="2.6" fill="#fffdf9" />
      </svg>
    </span>
  )
}
