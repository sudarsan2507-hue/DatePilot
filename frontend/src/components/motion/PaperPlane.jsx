import './motion.css'

// Invite card (gap #8): a paper plane leaves the "Copy link" button. Remount with a new key to replay.
export default function PaperPlane() {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute right-6 top-0">
      <svg width="150" height="90" viewBox="0 0 150 90" fill="none" className="absolute -right-2 -top-16 overflow-visible">
        <path d="M10 80 C 50 78, 90 50, 128 14" pathLength="1" stroke="#a65d45" strokeWidth="1.4" strokeDasharray="0.02 0.03" strokeLinecap="round" className="dp-plane-trail" />
      </svg>
      <svg width="26" height="22" viewBox="0 0 26 22" fill="none" className="dp-plane absolute -top-4 right-2">
        <path d="M1 10 L25 1 L17 21 L12 13 Z" fill="#fffdf9" stroke="#2b211c" strokeWidth="1.3" strokeLinejoin="round" />
        <path d="M12 13 L25 1" stroke="#2b211c" strokeWidth="1.3" />
      </svg>
    </span>
  )
}
