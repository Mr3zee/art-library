import type { CSSProperties } from 'react'

/**
 * The print of a library on the pocket of an open book: the name between two ornaments in a double frame, and beside it a field for the stamp with
 * its ring. These are real elements and no pseudo-elements, because `paintInk` draws the same print for the book that moves.
 */
export function PocketPrint({ place, name }: { place: CSSProperties; name: string }) {
  return (
    <div className="page-pocket" aria-hidden style={place}>
      <div className="pocket-name">
        <svg viewBox="0 0 34 10">
          <path d={`${ornamentAt(0)}${ornamentAt(8.2)}`} />
        </svg>
        {name}
      </div>
      <div className="pocket-stamp">
        <svg viewBox="-9 -9 18 18">
          <circle r="8.6" strokeWidth="0.3" />
        </svg>
      </div>
    </div>
  )
}

/** A line that is thin at its ends, with a lozenge in its middle. `y` is its upper edge. */
const ornamentAt = (y: number) => `M0 ${String(y + 0.9)}l15-.15 2-.75 2 .75 15 .15-15 .15-2 .75-2-.75Z`
