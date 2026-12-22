import type { RowView } from 'art-library-client'
import { memo } from 'react'
import { tokens } from '../design/design.ts'
import { Board } from './Board.tsx'
import { BrassLabel } from './BrassLabel.tsx'
import { ShelfBook, type BookActions, type Push } from './ShelfBook.tsx'

/** A book that landed on the shelf and pushes its neighbors. */
export interface Landing {
  itemId: string
  number: number
}

interface BookRowProps {
  row: RowView
  label: string
  left: number
  /** The number of boards above this row. */
  start: number
  seed: number
  width: number
  rowHeight: number
  scale: number
  awayIds: readonly string[]
  openId: string | null
  tabStop: string | null
  landing: Landing | null
  tidyUp: number
  actions: BookActions
  /** The text on the brass label, or `null` for a row without a label. */
  sign: string | null
  isAimed?: boolean
}

/**
 * The books of a named shelf or of the cart with their boards. It depends only on its own row, so a change
 * renders only the rows that changed.
 */
export const BookRow = memo(function BookRow(props: BookRowProps) {
  const { row, label, left, start, seed, width, rowHeight, scale, awayIds, openId, tabStop, landing } = props
  const openIndex = row.books.findIndex((placed) => placed.book.itemId === openId)
  const landedIndex = row.books.findIndex((placed) => placed.book.itemId === landing?.itemId)
  const plank = tokens['size.plank'] * scale

  return (
    <section
      className="book-row"
      data-aimed={props.isAimed ?? false}
      style={{ left, top: start * rowHeight, width, height: row.boards * rowHeight }}
      aria-label={label}
    >
      {Array.from({ length: row.boards }, (_, board) => (
        <Board
          key={board}
          number={board}
          seed={seed + start + board * 3}
          width={width}
          height={rowHeight}
          filledMm={filledWidth(row, board)}
        >
          {board === 0 && props.sign !== null && <BrassLabel text={props.sign} />}
        </Board>
      ))}
      <ul className="book-row-books" style={{ top: rowHeight - plank }}>
        {row.books.map((placed, index) => (
          <ShelfBook
            key={placed.book.itemId}
            placed={placed}
            scale={scale}
            rowHeight={rowHeight}
            isAway={awayIds.includes(placed.book.itemId)}
            isTabStop={tabStop === placed.book.itemId || (tabStop === null && index === 0)}
            relax={openIndex >= 0 ? relaxAngle(row, index, openIndex) : 0}
            push={landedIndex >= 0 && landing ? pushFrom(index - landedIndex, landing.number) : null}
            tidyUp={props.tidyUp}
            index={index}
            actions={props.actions}
          />
        ))}
      </ul>
    </section>
  )
})

function filledWidth(row: RowView, board: number): number {
  return row.books.reduce(
    (end, placed) => (placed.board === board ? Math.max(end, placed.offsetMm + placed.book.thicknessMm) : end),
    0,
  )
}

/** The neighbors of a book that is away lean a little into its place. */
function relaxAngle(row: RowView, index: number, openIndex: number): number {
  const open = row.books[openIndex]
  const book = row.books[index]
  if (!open || !book || book.board !== open.board || book.leanDegrees > 0) return 0
  const widest = (Math.asin(Math.min(1, open.book.thicknessMm / book.book.heightMm)) * 180) / Math.PI
  if (index === openIndex + 1) return -Math.min(tokens['motion.relax'], widest * 0.7)
  if (index === openIndex - 1) return Math.min(tokens['motion.relax'] / 3, widest * 0.2)
  return 0
}

function pushFrom(distance: number, number: number): Push | null {
  if (distance === 0 || Math.abs(distance) > 4) return null
  return { number, degrees: Math.sign(distance) * (tokens['motion.push'] / Math.abs(distance)) }
}
