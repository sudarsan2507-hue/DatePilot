import './motion.css'

// Hero (gap #6): the three steps, in order, with a line that fills once on load.
const STEPS = [
  ['Answer privately', 'Each of you, on your own phone'],
  ['Keep what you share', 'Only the overlap is shown'],
  ['Get three plans', 'In budget, open, a short drive'],
]

export default function HowItWorks({ className = '' }) {
  return (
    <div className={className}>
      <h2 className="sr-only">How it works</h2>
      <ol className="relative grid grid-cols-3 gap-4">
        <span className="absolute left-[6px] right-[calc(33.333%-17px)] top-[6px] h-px bg-line" aria-hidden="true" />
        <span className="dp-how-line absolute left-[6px] right-[calc(33.333%-17px)] top-[6px] h-px bg-accent-soft" aria-hidden="true" />
        {STEPS.map(([title, note], i) => (
          <li key={title} className="dp-how-step relative pt-6">
            <span className="absolute left-0 top-0 h-[13px] w-[13px] rounded-full border-2 border-cream bg-accent-soft" aria-hidden="true" />
            <p className="text-sm text-ink"><span className="text-ink-3">{i + 1}.</span> {title}</p>
            <p className="mt-0.5 text-xs leading-snug text-ink-3">{note}</p>
          </li>
        ))}
      </ol>
    </div>
  )
}
