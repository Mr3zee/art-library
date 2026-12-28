import { DESK } from '../deskPlan.ts'

/** The printed lines: a red one below the head of the card, and four blue ones. The red one ends before the round edge of the card. */
export function Rules() {
  const { width, height } = DESK.card
  return (
    <svg className="card-rules" viewBox={`0 0 ${String(width)} ${String(height)}`} preserveAspectRatio="none" aria-hidden>
      {[22.6, 38.8, 54.8, 70.8, 86.8].map((y) => (
        <line key={y} x1={y < 30 ? 1.2 : 7} x2={width - (y < 30 ? 1.2 : 7)} y1={y} y2={y} />
      ))}
    </svg>
  )
}

export function Title({ text, library }: { text: string; library: string | null }) {
  return (
    <h2>
      {text}
      {library && <small dir="auto">{library}</small>}
    </h2>
  )
}
