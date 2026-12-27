import type { CSSProperties } from 'react'

/**
 * The print of a library on the pocket of an open book: the name between two ornaments in a double frame, and beside it a field for the stamp with
 * its ring. These are real elements and no pseudo-elements, because `paintInk` draws the same print for the book that moves.
 */
export function PocketPrint({ place, name }: { place: CSSProperties; name: string }) {
  return (
    <div className="page-pocket" aria-hidden style={place}>
      <div className="pocket-name">
        <Ornament />
        <span>{name}</span>
        <Ornament />
      </div>
      <div className="pocket-stamp">
        <svg viewBox="-9 -9 18 18">
          <circle r="8.6" strokeWidth="0.3" />
          <circle r="7.7" strokeWidth="0.18" />
        </svg>
      </div>
    </div>
  )
}

/** A line that is thin at its ends, with a lozenge in its middle. */
const Ornament = () => (
  <svg className="pocket-ornament" viewBox="0 0 34 1.8">
    <path d="M0 0.9 15 0.75 17 0 19 0.75 34 0.9 19 1.05 17 1.8 15 1.05Z" />
  </svg>
)
