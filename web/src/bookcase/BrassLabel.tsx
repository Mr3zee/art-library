import type { CSSProperties } from 'react'

/** The brass holder with the paper label of a shelf. A long name gets a wider holder. */
export function BrassLabel({ text }: { text: string }) {
  return (
    <div className="brass-label" aria-hidden style={{ '--letters': countCells(text) } as CSSProperties}>
      <i className="screw" />
      <div className="brass-label-paper">
        <span>{text}</span>
      </div>
      <i className="screw" />
    </div>
  )
}

/** The width of the text in letters. A letter of an East Asian script and an emoji are as wide as two letters. */
function countCells(text: string): number {
  const letters = Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment)
  return letters.reduce((sum, letter) => sum + ((letter.codePointAt(0) ?? 0) > 0x2e00 ? 2 : 1), 0)
}
