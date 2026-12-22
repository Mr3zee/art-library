import type { ReactNode } from 'react'
import { mm } from '../book/style.ts'
import './bookcase.css'

interface BoardProps {
  /** The number of the board from the top, for the place in the row and for the part of the wood. */
  number: number
  seed: number
  width: number
  height: number
  /** The width of the books, which cast a shadow. */
  filledMm: number
  children?: ReactNode
}

/** The space of one board: the back, the sides, the plank below, and the lower side of the plank above. */
export function Board({ number, seed, width, height, filledMm, children }: BoardProps) {
  const style = {
    top: number * height,
    width,
    height,
    '--grain-x': `${String((seed * 389) % 1500)}px`,
    '--grain-y': `${String((seed * 97) % 260)}px`,
  }
  return (
    <div className="board" style={style}>
      <div className="board-back">
        {filledMm > 0 && <div className="board-cast" style={{ width: mm(filledMm + 30) }} />}
      </div>
      <div className="board-ceiling" />
      <div className="board-wall" data-side="left" />
      <div className="board-wall" data-side="right" />
      <div className="board-floor">
        {filledMm > 0 && <div className="board-cast" style={{ width: mm(filledMm + 14) }} />}
      </div>
      <div className="board-edge">{children}</div>
    </div>
  )
}
