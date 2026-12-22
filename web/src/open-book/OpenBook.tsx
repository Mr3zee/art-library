import type { BookView } from 'art-library-client'
import { animate, motion, useMotionTemplate, useMotionValue, useTransform, type MotionValue } from 'motion/react'
import { useEffect, useEffectEvent, useRef, type CSSProperties } from 'react'
import { Cover, Spine } from '../book/BookBody.tsx'
import { bookStyle, cssVariable, depthOf, FLAT, isGilded, lightOn, mm, ribbonColor, weightOf } from '../book/style.ts'
import { dateText, formatName, statusName } from '../book/text.ts'
import { tokens } from '../design/design.ts'
import { easing, prefersReducedMotion, seconds, spring } from '../design/motion.ts'
import type { Geometry } from '../scene/geometry.ts'
import type { Point } from '../hand/CarriedBook.tsx'
import { playSound } from '../sound/player.ts'
import { LibraryCard } from './LibraryCard.tsx'
import './open-book.css'

interface OpenBookProps {
  book: BookView
  geometry: Geometry
  /** Returns the current place of the book on the shelf. */
  getPlace: () => Point
  /** `false` closes the book and puts it back. */
  isOpen: boolean
  onClose: () => void
  onReturned: () => void
}

/** The part of the thickness that is the front cover. */
const COVER_BOARD_MM = 1.6

/** How deep the card is in its pocket before the book is open, in percent of its height. */
const CARD_IN_POCKET = 16

/**
 * The book in front of the reader. It is as large as the open book needs it, and a small scale puts it
 * on the shelf. So the text is sharp when the user reads it.
 */
export function OpenBook({ book, geometry, getPlace, isOpen, onClose, onReturned }: OpenBookProps) {
  const { camera, width, height } = geometry
  const readingMm = Math.min(
    (height * tokens['scene.reading-height']) / book.heightMm,
    (width * 0.46) / book.widthMm,
  )
  const shelfScale = geometry.mm / readingMm
  const pageWidth = book.widthMm * readingMm
  // The page is on the plane where the camera has no enlargement.
  const readingZ = -(book.thicknessMm - COVER_BOARD_MM) * readingMm
  const readingY = height / 2 + (book.heightMm * readingMm) / 2
  const shelfZ = -depthOf(book) * geometry.mm

  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const z = useMotionValue(shelfZ)
  const scale = useMotionValue(shelfScale)
  const turn = useMotionValue(0)
  const hinge = useMotionValue(0)
  const pitch = useMotionValue(0)
  const cardShift = useMotionValue(CARD_IN_POCKET)
  const cardY = useMotionTemplate`${cardShift}%`
  const sheets = [useMotionValue(0), useMotionValue(0), useMotionValue(0)] as const
  const ribbonAngle = useMotionValue(0)
  const ribbonLength = useMotionValue(0)
  const weight = weightOf(book)
  const depth = useMotionValue(FLAT)
  const box = useMotionTemplate`scaleZ(${depth})`
  const coverAngle = useTransform(hinge, (value) => 90 + value)
  const pageShade = useTransform(hinge, [-180, -90, 0], [0, 0.35, 0.8])
  const card = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDivElement>(null)

  const pullOut = useEffectEvent(async (isCurrent: () => boolean) => {
    const place = getPlace()
    x.jump(place.x)
    y.jump(place.y)
    // React StrictMode starts an effect two times. Only the second one is current after this task.
    queueMicrotask(() => {
      if (isCurrent()) playSound('slide-out', { weight })
    })
    if (prefersReducedMotion()) {
      x.jump(width / 2)
      y.jump(readingY)
      z.jump(readingZ)
      scale.jump(1)
      turn.jump(-90)
      hinge.jump(-180)
      depth.jump(1)
      cardShift.jump(0)
      ribbonLength.jump(1)
      return
    }
    const slide = book.widthMm * geometry.mm * 0.72
    // A heavy book comes out slowly.
    const pull = { duration: seconds('motion.turn') * (0.55 + weight * 0.35), ease: easing('easing.pull') }
    animate(depth, 1, pull)
    animate(y, place.y - 5 * geometry.mm, pull)
    // The finger pulls the head of the spine, and the book turns on its foot until it is free.
    animate(pitch, [0, -tokens['motion.tip'] * 1.4, 0], { ...pull, times: [0, 0.36, 1] })
    await animate(z, slide, pull)
    if (!isCurrent()) return
    const turning = { duration: seconds('motion.turn'), ease: easing('easing.turn') }
    animate(x, (width - pageWidth) / 2, turning)
    animate(y, readingY, turning)
    animate(scale, 1, turning)
    animate(turn, -90, turning)
    await animate(z, readingZ, turning)
    if (!isCurrent()) return
    const opening = { duration: seconds('motion.open'), ease: easing('easing.open') }
    animate(x, width / 2, opening)
    animate(hinge, -180, opening)
    playSound('open', { weight })
    playSound('ribbon', { delay: opening.duration * 0.95 })
    // The cover takes some pages with it. They fall back, the last one first.
    sheets.forEach((sheet, index) => {
      const angle = -tokens['motion.pages-angle'] * (1 - index * 0.24)
      animate(sheet, [0, angle, angle * 0.86, 0], {
        duration: opening.duration * (1.35 - index * 0.12),
        times: [0, 0.42, 0.56, 1],
        delay: opening.duration * (0.1 + index * 0.07),
        ease: easing('easing.pendulum'),
      })
    })
    const swing = tokens['motion.ribbon-angle']
    animate(ribbonAngle, [swing, -swing * 0.7, swing * 0.45, -swing * 0.25, swing * 0.1, 0], {
      duration: seconds('motion.open') * 2.6,
      delay: opening.duration * 0.95,
      ease: easing('easing.pendulum'),
    })
    // The ribbon falls out when the cover is out of its way.
    animate(ribbonLength, 1, spring('motion.settle', opening.duration * 0.95))
    animate(cardShift, 0, spring('motion.travel', opening.duration * 0.8))
  })

  const putBack = useEffectEvent(async (isCurrent: () => boolean) => {
    if (!prefersReducedMotion()) {
      const closing = { duration: seconds('motion.open') * 0.72, ease: easing('easing.open') }
      // A book that isn't open yet has less to close.
      const share = Math.min(1, Math.abs(hinge.get()) / 180)
      animate(cardShift, CARD_IN_POCKET, { duration: closing.duration * share * 0.7, ease: closing.ease })
      animate(ribbonLength, 0, { duration: seconds('motion.fade') })
      for (const sheet of sheets) animate(sheet, 0, { duration: closing.duration * share * 0.5 })
      animate(x, (width - pageWidth) / 2, { ...closing, duration: closing.duration * share })
      await animate(hinge, 0, { ...closing, duration: closing.duration * share })
      if (!isCurrent()) return
      const place = getPlace()
      const turning = { duration: seconds('motion.turn') * 0.9, ease: easing('easing.turn') }
      animate(x, place.x, turning)
      animate(y, place.y - 5 * geometry.mm, turning)
      animate(scale, shelfScale, turning)
      animate(turn, 0, turning)
      await animate(z, book.widthMm * geometry.mm * 0.6, turning)
      if (!isCurrent()) return
      const slide = { duration: seconds('motion.turn') * 0.42, ease: easing('easing.drop') }
      animate(depth, FLAT, slide)
      playSound('put-back', { weight })
      animate(y, place.y, slide)
      await animate(z, shelfZ, slide)
    }
    if (isCurrent()) onReturned()
  })

  useEffect(() => {
    let isActive = true
    const isCurrent = () => isActive
    if (isOpen) {
      card.current?.focus({ preventScroll: true })
      void pullOut(isCurrent)
    } else void putBack(isCurrent)
    return () => {
      isActive = false
    }
  }, [isOpen])

  // The focus stays in the book. The listener is on the window, because a click can remove the focus.
  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !dialog.current) return
      const stops = [...dialog.current.querySelectorAll<HTMLElement>('[tabindex="0"], button, input, textarea, a[href]')]
      const current = stops.findIndex((stop) => stop === document.activeElement)
      const next = current < 0 ? 0 : current + (event.shiftKey ? -1 : 1)
      stops.at(next % stops.length)?.focus({ preventScroll: true })
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [isOpen])

  // The size of the window changed while the user reads.
  const refit = useEffectEvent(() => {
    if (!isOpen || hinge.get() > -179) return
    x.jump(width / 2)
    y.jump(readingY)
    z.jump(readingZ)
  })
  useEffect(() => {
    refit()
  }, [width, height])

  const inset = book.thicknessMm - COVER_BOARD_MM
  return (
    <div
      className="reader"
      style={{
        perspective: camera.distance,
        perspectiveOrigin: `${String(width / 2)}px ${String(height / 2)}px`,
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <motion.div
        className="reader-book"
        data-scale
        ref={dialog}
        role="dialog"
        aria-modal
        aria-label={book.title}
        style={{
          ...bookStyle(book),
          ...lightOn(0.5),
          ...cssVariable('--mm', `${String(readingMm)}px`),
          x,
          y,
          z,
          scale,
          rotateX: pitch,
          rotateY: turn,
        }}
      >
        <motion.div className="book" data-binding={book.binding} data-foil={isGilded(book)} style={{ transform: box }}>
          <div className="book-side book-side-back" />
          <div className="book-top" />
          <Spine book={book} />

          <div className="page-block" style={{ left: mm(inset) }}>
            <div className="page-block-board" />
            <div className="page-block-edges" />
            <TitlePage book={book} />
            <button type="button" className="put-back" onClick={onClose}>
              Put back
            </button>
            <motion.div className="page-shade" style={{ opacity: pageShade }} />
          </div>
          {sheets.map((sheet, index) => (
            <Sheet key={index} angle={sheet} left={mm(inset + 0.1 + index * 0.1)} />
          ))}

          <motion.div className="front-board" style={{ rotateY: coverAngle }}>
            <div className="front-board-edge" />
            <div className="front-board-outside">
              <Cover book={book} showsImage />
            </div>
            <div className="front-board-inside">
              <div className="endpaper">
                <LibraryCard book={book} ref={card} y={cardY} />
              </div>
            </div>
          </motion.div>
          {book.ribbon && (
            <motion.div
              className="reader-ribbon"
              style={{
                left: mm(inset + 0.4),
                rotateY: 90,
                rotateZ: ribbonAngle,
                scaleY: ribbonLength,
                ...cssVariable('--ribbon', ribbonColor(book.ribbon)),
              }}
            >
              <span className="reader-ribbon-tag">{statusName(book.ribbon)}</span>
            </motion.div>
          )}
        </motion.div>
      </motion.div>
    </div>
  )
}

/** A page that moves with the air. It is in the DOM all the time, but only visible when it moves. */
function Sheet({ angle, left }: { angle: MotionValue<number>; left: string }) {
  const rotateY = useTransform(angle, (value) => 90 + value)
  const opacity = useTransform(angle, (value) => Math.min(1, Math.max(0, -value / 9)))
  return <motion.div className="loose-sheet" aria-hidden style={{ left, rotateY, opacity }} />
}

function TitlePage({ book }: { book: BookView }) {
  return (
    <div className="title-page">
      <header>
        <p className="title-page-authors">{book.authors.join(', ')}</p>
        <h2 style={{ '--letters': book.title.length } as CSSProperties}>{book.title}</h2>
        {book.subtitle && <p className="title-page-subtitle">{book.subtitle}</p>}
      </header>
      <svg className="title-page-ornament" viewBox="0 0 120 24" aria-hidden>
        <path d="M2 12h38M80 12h38" />
        <path d="M60 3c5 5 9 7 14 9-5 2-9 4-14 9-5-5-9-7-14-9 5-2 9-4 14-9z" />
        <circle cx="60" cy="12" r="2.600" />
      </svg>
      <footer>
        {book.format && (
          <p className="format-stamp">
            <span className="visually-hidden">Format: </span>
            {formatName(book.format)}
          </p>
        )}
        {book.publisher && <p className="title-page-publisher">{book.publisher}</p>}
        <p className="title-page-facts">
          {[book.publishDate && dateText(book.publishDate), book.pageCount && `${String(book.pageCount)} pages`]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {book.isPlaceholder && <p>The catalog has no data about this book.</p>}
      </footer>
    </div>
  )
}
