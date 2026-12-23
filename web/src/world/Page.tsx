import type { BookView, ReadView } from 'art-library-client'
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react'
import { paintInk, RULE_SHARE } from './books/inkPainter.ts'
import { pagesOf, type Sheet, type Spread } from './books/spread.ts'
import { dateText, formatName, statusName, surnames } from './books/text.ts'
import './page.css'

const RATINGS = Array.from({ length: 10 }, (_, index) => index + 1)
/** The smallest text of the pages on a small screen. */
const REPAINT_MS = 220

interface PageProps {
  book: BookView
  /** The place of the pages on the screen, or `null` when there is no 3D scene. */
  spread: Spread | null
  pixelRatio: number
  /** The book lies open in front of the reader. */
  isReading: boolean
  /** Gets a picture of the text for the time in which the book moves. */
  onInk: (canvas: HTMLCanvasElement) => void
  /** The elements are visible, so the picture isn't necessary. */
  onSettled: () => void
  onClose: () => void
}

/** What the Tab key reaches. */
const FOCUSABLE = ['[tabindex="0"]', 'a[href]', ...['button', 'input', 'select', 'textarea', '[contenteditable]'].map((each) => `${each}:not(:disabled, [tabindex="-1"])`)].join()

/**
 * The text of the open book. The elements are over the pages of the 3D scene all the time, and they take their places
 * from the same numbers. They are visible when the book is at rest. While it moves, the pages have a picture of them.
 */
export function Page({ book, spread, pixelRatio, isReading, onInk, onSettled, onClose }: PageProps) {
  const root = useRef<HTMLDivElement>(null)
  const ink = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const hasScene = spread !== null
  const isPainted = useRef(false)

  // The first picture must be there before the first frame. A new size of the window doesn't change the picture, and only a
  // much larger book needs more pixels, so a later one can wait.
  const scale = spread?.scale ?? 0
  useLayoutEffect(() => {
    if (!hasScene) return
    const paint = () => {
      if (!ink.current) return
      const canvas = document.createElement('canvas')
      paintInk(ink.current, canvas, pixelRatio)
      onInk(canvas)
      isPainted.current = true
    }
    if (!isPainted.current) {
      paint()
      return
    }
    const timer = setTimeout(paint, REPAINT_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [book, scale, pixelRatio, hasScene, onInk])

  useEffect(() => {
    if (!isReading || !root.current) return
    const { current } = root
    // The two texts are at the same place, so the change isn't visible.
    const settle = () => {
      onSettled()
    }
    const fade = (parseFloat(getComputedStyle(current).transitionDuration) || 0) * 1000
    const timer = setTimeout(settle, fade + 30)
    return () => {
      clearTimeout(timer)
    }
  }, [isReading, onSettled])

  useEffect(() => {
    card.current?.focus({ preventScroll: true })
    // The focus stays in the book. The listener is on the window, because a click can remove the focus.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !root.current) return
      const stops = [...root.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
      const current = stops.findIndex((stop) => stop === document.activeElement)
      const next = current < 0 ? 0 : current + (event.shiftKey ? -1 : 1)
      stops.at(next % stops.length)?.focus({ preventScroll: true })
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  const pages = pagesOf(book)
  const at = ({ left, top, width, height }: Sheet): CSSProperties => ({ left: mm(left + pages.width), top: mm(top), width: mm(width), height: mm(height) })
  const place: CSSProperties = spread
    ? { left: spread.x - pages.width * spread.scale, top: spread.y, width: mm(pages.width * 2), height: mm(pages.fullHeight) }
    : {}
  const text = { ...pages.card, height: pages.pocket.top - pages.card.top }
  return (
    <div
      ref={root}
      className="page"
      role="dialog"
      aria-modal
      aria-label={book.title}
      data-scale
      data-ready={isReading || !hasScene}
      data-plain={!hasScene}
      style={{ ...place, '--mm': `${String(spread?.scale ?? 2)}px`, '--rule-share': RULE_SHARE } as CSSProperties}
    >
      <div ref={ink} className="page-ink">
        <div className="page-card" ref={card} tabIndex={0} role="group" aria-label="Library card" style={at(text)}>
          <header>
            <span dir="auto">{surnames(book.authors) || 'Unknown author'}</span>
            <strong dir="auto">{book.title}</strong>
          </header>
          <div className="page-columns" aria-hidden>
            <span>Date read</span>
            <span>Rating</span>
          </div>
          {/* The free lines are for the next entries. */}
          <ol data-rules data-clip>
            {book.reads.map((read) => (
              <Read key={read.id} read={read} />
            ))}
            {book.reads.length === 0 && <li className="visually-hidden">No reads yet</li>}
          </ol>
        </div>
        <div className="page-pocket" aria-hidden style={at(pages.pocket)}>
          <span>Art Library</span>
        </div>
        <div className="page-title" style={at({ left: 0, top: 0, width: pages.width, height: pages.height })}>
          <header>
            <p className="page-authors" dir="auto">{book.authors.join(', ')}</p>
            <h2 dir="auto" data-long={book.title.length > 40} data-clip>{book.title}</h2>
            {book.subtitle && <p dir="auto">{book.subtitle}</p>}
          </header>
          <footer>
            {book.format && (
              <p className="page-stamp">
                <span className="visually-hidden">Format: </span>
                {formatName(book.format)}
              </p>
            )}
            {book.ribbon && <p className="page-status">{statusName(book.ribbon)}</p>}
            {book.publisher && <p dir="auto">{book.publisher}</p>}
            <p>{[book.publishDate && dateText(book.publishDate), book.pageCount && `${String(book.pageCount)} pages`].filter(Boolean).join(' · ')}</p>
            {book.isPlaceholder && <p>The catalog has no data about this book.</p>}
          </footer>
        </div>
        <button type="button" className="page-tab" style={at(pages.tab)} onClick={onClose}>
          Put back
        </button>
      </div>
    </div>
  )
}

const mm = (value: number) => `calc(var(--mm) * ${value.toFixed(3)})`

function Read({ read }: { read: ReadView }) {
  return (
    <li>
      <span className="page-date">{dateText(read.date, 'short')}</span>
      {read.rating && (
        <span className="page-rating" role="img" aria-label={`Rated ${String(read.rating)} of 10`}>
          {RATINGS.map((value) => (
            <i key={value} data-stamped={value === read.rating}>
              {value}
            </i>
          ))}
        </span>
      )}
      {read.review && <p dir="auto">{read.review}</p>}
    </li>
  )
}
