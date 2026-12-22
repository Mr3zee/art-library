import type { BookView, PlacedBookView } from 'art-library-client'
import { animate, motion, useMotionValue } from 'motion/react'
import { memo, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { BookBody } from '../book/BookBody.tsx'
import { mm } from '../book/style.ts'
import { describeBook } from '../book/text.ts'
import { tokens } from '../design/design.ts'
import { easing, prefersReducedMotion, seconds, spring } from '../design/motion.ts'

export interface BookActions {
  onPress: (event: PointerEvent<HTMLElement>, itemId: string) => void
  onKey: (event: KeyboardEvent<HTMLElement>, itemId: string) => void
  onFocus: (itemId: string) => void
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
  index: number
  actions: BookActions
}

/** The start speed of a swing that goes about one degree far. */
const SPEED_FOR_ANGLE = 18

/** A book that the user looks at is probably the next one to open. */
function preloadCover(book: BookView) {
  if (book.coverUrl) new Image().src = book.coverUrl
}

export const ShelfBook = memo(function ShelfBook(props: ShelfBookProps) {
  const { placed, scale, rowHeight, isAway, isTabStop, relax, push, tidyUp, index, actions } = props
  const { book } = placed
  const targetX = placed.offsetMm * scale
  const targetY = placed.board * rowHeight
  const targetAngle = -placed.leanDegrees + relax

  const x = useMotionValue(targetX)
  const y = useMotionValue(targetY)
  const z = useMotionValue(0)
  const rotate = useMotionValue(targetAngle)
  const last = useRef({ scale, tidyUp, isAway })
  const [isTipped, setIsTipped] = useState(false)

  useEffect(() => {
    const before = last.current
    last.current = { scale, tidyUp, isAway }
    // A new size of the window isn't a motion of the book. An empty place has nothing to move.
    if (before.scale !== scale || isAway || before.isAway || prefersReducedMotion()) {
      x.jump(targetX)
      y.jump(targetY)
      rotate.jump(targetAngle)
      return
    }
    if (before.tidyUp === tidyUp) {
      animate(x, targetX, spring('motion.settle'))
      animate(y, targetY, spring('motion.settle'))
      animate(rotate, targetAngle, spring('motion.settle'))
      return
    }
    // The books come out of the shelf in front of each other, pass, and slide back in.
    const delay = index * seconds('motion.stagger')
    const travel = tokens['motion.travel'].duration
    const out = (book.widthMm + (index % 3) * 16) * scale
    animate(z, [0, out, out, 0], { duration: travel * 2, times: [0, 0.27, 0.68, 1], ease: [easing('easing.rise'), 'linear', easing('easing.drop')], delay })
    animate(rotate, [null, 0, 0, targetAngle], { duration: travel * 2.2, times: [0, 0.2, 0.85, 1], delay })
    const move = spring('motion.travel', delay + travel * 0.45)
    animate(x, targetX, move)
    animate(y, targetY, move)
  }, [targetX, targetY, targetAngle, scale, tidyUp, isAway, index, book, x, y, z, rotate])

  const pushNumber = push?.number
  const pushDegrees = push?.degrees ?? 0
  useEffect(() => {
    if (pushNumber === undefined || prefersReducedMotion()) return
    animate(rotate, targetAngle, { ...spring('motion.swing'), velocity: pushDegrees * SPEED_FOR_ANGLE })
    // Only a new push moves the book. The other effect follows the target angle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pushNumber])

  const tip = isTipped && !isAway
  return (
    <motion.li className="shelf-book" style={{ x, y, z, rotate, width: mm(book.thicknessMm), height: mm(book.heightMm) }}>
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
        transition={spring('motion.pull')}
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
        <BookBody book={book} />
      </motion.button>
    </motion.li>
  )
})
