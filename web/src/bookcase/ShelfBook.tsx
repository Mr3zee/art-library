import type { BookView, PlacedBookView } from 'art-library-client'
import { animate, motion, useMotionValue } from 'motion/react'
import { memo, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { BookBody, type Sides } from '../book/BookBody.tsx'
import { depthOf, lightOn, mm, weightOf } from '../book/style.ts'
import { describeBook } from '../book/text.ts'
import { tokens } from '../design/design.ts'
import { easing, prefersReducedMotion, seconds, spring } from '../design/motion.ts'

export interface BookActions {
  onPress: (event: PointerEvent<HTMLElement>, itemId: string) => void
  onKey: (event: KeyboardEvent<HTMLElement>, itemId: string) => void
  onFocus: (itemId: string) => void
  onBlur: () => void
  /** The focus came to a row that has no book in the DOM. */
  onEnter: (rowId: string) => void
  /** Opens the book without a pointer or a key, for example from a screen reader. */
  onActivate: (itemId: string) => void
}

/** @property number is different for each push */
export interface Push {
  number: number
  degrees: number
}

interface ShelfBookProps {
  placed: PlacedBookView
  board: number
  /** The old place of a book that comes from outside of the window during a tidy-up. */
  enterFrom: PlacedBookView | null
  enterBoard: number
  /** The size of one millimeter in pixels. */
  scale: number
  rowHeight: number
  /** A hand or the reader has the book, so its place on the shelf is empty. */
  isAway: boolean
  isTabStop: boolean
  /** The extra angle that a book has when its neighbor is away. */
  relax: number
  push: Push | null
  tidyUp: number
  sides: Sides
  /** The direction to the lamp, from -1 at the left to 1 at the right. */
  lampSide: number
  /** How far the right neighbor stands in front of this book, in millimeters. */
  occlusion: number
  /** The position between the books in the DOM, for the order of the motion. */
  order: number
  /** The position on the shelf, from 1. */
  position: number
  count: number
  actions: BookActions
}

const MAX_STAGGERED = 24

/** The time until the last book of a tidy-up is at its place. */
export const TIDY_SECONDS =
  tokens['motion.travel'].duration * 2.4 + (MAX_STAGGERED * tokens['motion.stagger']) / 1000

/** The start speed of a swing that goes about one degree far. */
const SPEED_FOR_ANGLE = 18

/** A book that the user looks at is probably the next one to open. */
function preloadCover(book: BookView) {
  if (book.coverUrl) new Image().src = book.coverUrl
}

export const ShelfBook = memo(function ShelfBook(props: ShelfBookProps) {
  const { placed, scale, rowHeight, isAway, isTabStop, relax, push, tidyUp, order, enterFrom, actions } = props
  const { book } = placed
  const weight = weightOf(book)
  const targetX = placed.offsetMm * scale
  const targetY = props.board * rowHeight
  const targetAngle = -placed.leanDegrees + relax

  const x = useMotionValue(enterFrom ? enterFrom.offsetMm * scale : targetX)
  const y = useMotionValue(enterFrom ? props.enterBoard * rowHeight : targetY)
  const rest = (tokens['size.setback'] - depthOf(book)) * scale
  const z = useMotionValue(rest)
  const rotate = useMotionValue(targetAngle)
  const last = useRef({ scale, tidyUp: enterFrom ? -1 : tidyUp, isAway })
  const [isTipped, setIsTipped] = useState(false)

  useEffect(() => {
    const before = last.current
    last.current = { scale, tidyUp, isAway }
    // A new size of the window isn't a motion of the book. An empty place has nothing to move.
    if (before.scale !== scale || isAway || before.isAway || prefersReducedMotion()) {
      x.jump(targetX)
      y.jump(targetY)
      z.jump(rest)
      rotate.jump(targetAngle)
      return
    }
    if (before.tidyUp === tidyUp) {
      animate(x, targetX, spring('motion.settle', 0, weight))
      animate(y, targetY, spring('motion.settle', 0, weight))
      // The books lean into a gap and wobble until they rest.
      animate(rotate, targetAngle, spring('motion.swing', 0, weight))
      return
    }
    // The books come out of the shelf in front of each other, pass, and slide back in.
    const delay = Math.min(order, MAX_STAGGERED) * seconds('motion.stagger')
    const travel = tokens['motion.travel'].duration
    const out = (book.widthMm + (order % 3) * 16) * scale
    animate(z, [rest, out, out, rest], { duration: travel * 2, times: [0, 0.27, 0.68, 1], ease: [easing('easing.rise'), 'linear', easing('easing.drop')], delay })
    animate(rotate, [null, 0, 0, targetAngle], { duration: travel * 2.2, times: [0, 0.2, 0.85, 1], delay })
    const move = spring('motion.travel', delay + travel * 0.45)
    animate(x, targetX, move)
    animate(y, targetY, move)
    // The order only spreads the start of a tidy-up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetX, targetY, targetAngle, scale, tidyUp, isAway])

  const pushNumber = push?.number
  const pushDegrees = push?.degrees ?? 0
  useEffect(() => {
    if (pushNumber === undefined || prefersReducedMotion()) return
    animate(rotate, targetAngle, { ...spring('motion.swing', 0, weight), velocity: pushDegrees * SPEED_FOR_ANGLE })
    // Only a new push moves the book. The other effect follows the target angle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pushNumber])

  const tip = isTipped && !isAway
  return (
    <motion.li
      className="shelf-book"
      aria-posinset={props.position}
      aria-setsize={props.count}
      style={{
        x,
        y,
        z,
        rotate,
        width: mm(book.thicknessMm),
        height: mm(book.heightMm),
        ...lightOn(props.lampSide, props.occlusion),
      }}
    >
      <motion.button
        type="button"
        className="shelf-book-handle"
        data-item={book.itemId}
        data-away={isAway}
        aria-label={describeBook(book)}
        aria-describedby="book-help"
        aria-hidden={isAway}
        tabIndex={isTabStop && !isAway ? 0 : -1}
        initial={false}
        animate={{ rotateX: tip ? -tokens['motion.tip'] : 0, z: tip ? 7 * scale : 0 }}
        transition={spring('motion.pull', 0, weight)}
        onPointerEnter={(event) => {
          if (event.pointerType !== 'mouse') return
          setIsTipped(true)
          preloadCover(book)
        }}
        onPointerLeave={(event) => {
          if (event.currentTarget !== document.activeElement) setIsTipped(false)
        }}
        onFocus={(event) => {
          if (event.currentTarget.matches(':focus-visible')) setIsTipped(true)
          preloadCover(book)
          actions.onFocus(book.itemId)
        }}
        onBlur={() => {
          setIsTipped(false)
          actions.onBlur()
        }}
        onPointerDown={(event) => {
          actions.onPress(event, book.itemId)
        }}
        onClick={(event) => {
          // A pointer click has a count, and `onPointerDown` handles it.
          if (event.detail === 0) actions.onActivate(book.itemId)
        }}
        onKeyDown={(event) => {
          actions.onKey(event, book.itemId)
        }}
      >
        <BookBody book={book} sides={isTipped || relax !== 0 ? 'both' : props.sides} />
      </motion.button>
    </motion.li>
  )
})
