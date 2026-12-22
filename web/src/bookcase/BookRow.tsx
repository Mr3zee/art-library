import type { PlacedBookView, RowView } from 'art-library-client'
import { memo, useEffect, useState } from 'react'
import type { Sides } from '../book/BookBody.tsx'
import { depthOf, weightOf } from '../book/style.ts'
import { tokens } from '../design/design.ts'
import { prefersReducedMotion } from '../design/motion.ts'
import { Board } from './Board.tsx'
import { BrassLabel } from './BrassLabel.tsx'
import { ShelfBook, TIDY_SECONDS, type BookActions, type Push } from './ShelfBook.tsx'

/** A book that landed on the shelf and pushes its neighbors. */
export interface Landing {
  itemId: string
  number: number
}

/** The boards that are near the view, from 0 at the top of the row. An empty window has `last` below `first`. */
export interface BoardWindow {
  first: number
  last: number
}

interface BookRowProps {
  row: RowView
  label: string
  left: number
  /** The number of boards above this row. */
  start: number
  /** Only the boards and the books in the window are in the DOM. */
  firstBoard: number
  lastBoard: number
  /** A book that stays in the DOM outside of the window, because it has the focus. */
  pinnedId: string | null
  /** The boards with a label. A long shelf has more than one, so one of them is always visible. */
  labelEvery: number
  seed: number
  width: number
  rowHeight: number
  scale: number
  /** The horizontal position of the camera from the left edge of the row. */
  cameraX: number
  /** The horizontal position of the lamp from the left edge of the row. */
  lampX: number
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
 * The books of a named shelf or of the cart with their boards. It depends only on its own row and on its own
 * window, so a change renders only the rows that changed.
 */
export const BookRow = memo(function BookRow(props: BookRowProps) {
  const { row, label, left, start, firstBoard, lastBoard, seed, width, rowHeight, scale, openId, landing } = props
  const window = { first: firstBoard, last: lastBoard }
  const moving = useTidyUp(row, props.tidyUp, window)
  const openIndex = openId === null ? -1 : row.books.findIndex((placed) => placed.book.itemId === openId)
  const landedIndex = landing ? row.books.findIndex((placed) => placed.book.itemId === landing.itemId) : -1
  const plank = tokens['size.plank'] * scale

  const mounted = row.books.flatMap((placed, index) => {
    const isNear = isInWindow(placed, window)
    const old = moving?.find((each) => each.book.itemId === placed.book.itemId)
    return isNear || old || placed.book.itemId === props.pinnedId ? [{ placed, index, old, isNear }] : []
  })
  const tabStop =
    mounted.find(({ placed }) => placed.book.itemId === props.tabStop) ?? mounted.find(({ isNear }) => isNear)
  const boards = Array.from({ length: row.boards }, (_, board) => board).slice(firstBoard, lastBoard + 1)

  return (
    <section
      className="book-row"
      data-row={row.id}
      data-aimed={props.isAimed ?? false}
      style={{ left, top: start * rowHeight, width, height: row.boards * rowHeight }}
      aria-label={label}
    >
      {boards.map((board) => (
        <Board
          key={board}
          number={board}
          seed={seed + start + board * 3}
          width={width}
          height={rowHeight}
          filledMm={filledWidth(mounted.map(({ placed }) => placed), board)}
        >
          {board % props.labelEvery === 0 && props.sign !== null && <BrassLabel text={props.sign} />}
        </Board>
      ))}
      {!tabStop && row.books.length > 0 && (
        // The books of this row are far from the view. The focus brings them here.
        <button
          type="button"
          className="visually-hidden"
          onFocus={() => {
            props.actions.onEnter(row.id)
          }}
        >
          {label}
        </button>
      )}
      <ul className="book-row-books" style={{ top: rowHeight - plank }}>
        {mounted.map(({ placed, index, old }, order) => (
          <ShelfBook
            key={placed.book.itemId}
            placed={placed}
            // During a tidy-up, a book from far away or to far away only goes to the edge of the window.
            board={old ? clamp(placed.board, firstBoard - 1, lastBoard + 1) : placed.board}
            enterFrom={old && !isInWindow(old, window) ? old : null}
            enterBoard={old ? clamp(old.board, firstBoard - 1, lastBoard + 1) : 0}
            scale={scale}
            rowHeight={rowHeight}
            sides={moving ? 'both' : visibleSides(row, index, scale, props.cameraX, props.awayIds)}
            lampSide={lampSideOf(props.lampX - placed.offsetMm * scale, scale)}
            occlusion={occlusionOf(row, index)}
            isAway={props.awayIds.includes(placed.book.itemId)}
            isTabStop={tabStop?.placed === placed}
            relax={openIndex >= 0 ? relaxAngle(row, index, openIndex) : 0}
            push={landedIndex >= 0 && landing ? pushFrom(index - landedIndex, landing.number, row.books[landedIndex]) : null}
            tidyUp={props.tidyUp}
            order={order}
            position={index + 1}
            count={row.books.length}
            actions={props.actions}
          />
        ))}
      </ul>
    </section>
  )
})

/**
 * After a tidy-up, returns the old places of the books that were or are in the window, until all of them
 * are at their new place. The other books of a long shelf don't move visibly, so they don't cost anything.
 */
function useTidyUp(row: RowView, tidyUp: number, window: BoardWindow): PlacedBookView[] | null {
  const [last, setLast] = useState({ row, tidyUp })
  const [moving, setMoving] = useState<PlacedBookView[] | null>(null)
  if (last.row !== row || last.tidyUp !== tidyUp) {
    setLast({ row, tidyUp })
    if (last.tidyUp !== tidyUp && last.row !== row && !prefersReducedMotion()) {
      const isNear = new Set(
        [...last.row.books, ...row.books].filter((each) => isInWindow(each, window)).map((each) => each.book.itemId),
      )
      setMoving(last.row.books.filter((each) => isNear.has(each.book.itemId)))
    } else if (last.row !== row) setMoving(null)
  }
  useEffect(() => {
    if (!moving) return
    const timer = setTimeout(() => {
      setMoving(null)
    }, TIDY_SECONDS * 1000)
    return () => {
      clearTimeout(timer)
    }
  }, [moving])
  return moving
}

function isInWindow(placed: PlacedBookView, window: BoardWindow): boolean {
  return placed.board >= window.first && placed.board <= window.last
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function filledWidth(books: PlacedBookView[], board: number): number {
  return books.reduce(
    (end, placed) => (placed.board === board ? Math.max(end, placed.offsetMm + placed.book.thicknessMm) : end),
    0,
  )
}

/**
 * The camera is in the middle of the room, so it sees only the side of a book that faces the middle, and only
 * above a lower neighbor or next to a gap.
 */
function visibleSides(row: RowView, index: number, scale: number, cameraX: number, awayIds: readonly string[]): Sides {
  const placed = row.books[index]
  if (!placed) return 'none'
  const isHidden = (neighbor: PlacedBookView | undefined) =>
    neighbor?.board === placed.board &&
    neighbor.book.heightMm >= placed.book.heightMm &&
    neighbor.leanDegrees === 0 &&
    placed.leanDegrees === 0 &&
    depthOf(neighbor.book) <= depthOf(placed.book) + 0.4 &&
    !awayIds.includes(neighbor.book.itemId)
  const left = placed.offsetMm * scale
  const right = left + placed.book.thicknessMm * scale
  if (right < cameraX) return isHidden(row.books[index + 1]) ? 'none' : 'front'
  if (left > cameraX) return isHidden(row.books[index - 1]) ? 'none' : 'back'
  return 'none'
}

/** From this distance in millimeters, the light comes only from the side. */
const LAMP_REACH_MM = 950

function lampSideOf(distance: number, scale: number): number {
  return Math.round(clamp(distance / (LAMP_REACH_MM * scale), -1, 1) * 20) / 20
}

function occlusionOf(row: RowView, index: number): number {
  const book = row.books[index]
  const next = row.books[index + 1]
  if (!book || next?.board !== book.board) return 0
  return Math.max(0, depthOf(book.book) - depthOf(next.book)) + (next.leanDegrees > 0 ? 5 : 1.2)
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

/** A heavy book pushes its neighbors more. */
function pushFrom(distance: number, number: number, landed: PlacedBookView | undefined): Push | null {
  if (!landed || distance === 0 || Math.abs(distance) > 4) return null
  const strength = tokens['motion.push'] * (0.5 + 1.4 * weightOf(landed.book))
  return { number, degrees: Math.sign(distance) * (strength / Math.abs(distance)) }
}
