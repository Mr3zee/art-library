import type { BookView } from 'art-library-client'
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react'
import { paintInk, RULE_SHARE } from '../books/inkPainter.ts'
import { pagesOf, type Sheet, type Spread } from '../books/spread.ts'
import { dateText, formatName, statusName, surnames } from '../books/text.ts'
import type { Engine } from '../Engine.ts'
import { NotFinished, Numbers } from '../papers/EntryForm.tsx'
import { moreWords, useWholeLines } from '../papers/useWholeLines.ts'
import { useNight } from '../useNight.ts'
import '../page.css'

interface FriendPageProps {
  engine: Engine | null
  book: BookView
  /** The place of the pages on the screen, or `null` when there is no 3D scene. */
  spread: Spread | null
  pixelRatio: number
  isReading: boolean
  isClosing: boolean
  /** The room of the friend, for a screen reader. */
  owner: string
  onClose: () => void
}

/** CSS pixels for one millimeter without the 3D scene. */
const PLAIN_SCALE = 2
const mm = (value: number) => `calc(var(--mm) * ${value.toFixed(3)})`

/**
 * The open book of a friend: the same pages as `Page`, and only for reading. It has no fields, no stamp, and no private note, and it gets no
 * view model. So no later change of the own page can bring a control in here.
 */
export function FriendPage({ engine, book, spread, pixelRatio, isReading, isClosing, owner, onClose }: FriendPageProps) {
  const root = useRef<HTMLDivElement>(null)
  const ink = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const isNight = useNight(engine)
  const long = useWholeLines(list, book)
  const isLong = long.isAbove || long.isBelow
  const hasScene = spread !== null
  const { scale = 0, x: left = 0, y: top = 0 } = spread ?? {}
  useLayoutEffect(() => {
    const { current } = ink
    if (!current || !engine || !hasScene) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const paint = () => {
      const canvas = document.createElement('canvas')
      engine.pulled.setInk(canvas, paintInk(current, canvas, pixelRatio))
    }
    const repaint = () => {
      clearTimeout(timer)
      timer = setTimeout(paint, REPAINT_MS)
    }
    // The first picture must be there before the first frame.
    paint()
    current.addEventListener('scroll', repaint, true)
    return () => {
      clearTimeout(timer)
      current.removeEventListener('scroll', repaint, true)
    }
  }, [engine, book, hasScene, scale, left, top, pixelRatio, isNight, isLong])
  useLayoutEffect(() => {
    engine?.pulled.setLayer(root.current)
    return () => {
      engine?.pulled.setLayer(null)
    }
  }, [engine])
  useEffect(() => {
    card.current?.focus({ preventScroll: true })
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const stops = [...(root.current?.querySelectorAll<HTMLElement>('[tabindex="0"], button') ?? [])]
      const current = stops.findIndex((stop) => stop === document.activeElement)
      stops.at((current < 0 ? 0 : current + (event.shiftKey ? -1 : 1)) % stops.length)?.focus({ preventScroll: true })
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  const pages = pagesOf(book)
  const at = (sheet: Sheet): CSSProperties => ({ left: mm(sheet.left + pages.width), top: mm(sheet.top), width: mm(sheet.width), height: mm(sheet.height) })
  const place: CSSProperties = spread ? { left: left - pages.width * scale, top, width: mm(pages.width * 2), height: mm(pages.height) } : {}
  const { reads, opinion } = book
  return (
    <div
      ref={root}
      className="page"
      role="dialog"
      aria-label={`${book.title}, in the library of ${owner}`}
      data-scale
      data-ready={isReading || !hasScene}
      data-night={isNight}
      data-plain={!hasScene}
      style={{ ...place, '--mm': `${String(spread?.scale ?? PLAIN_SCALE)}px`, '--rule-share': RULE_SHARE } as CSSProperties}
    >
      <div className="page-text">
        <div ref={ink} className="page-ink" inert={isClosing}>
          <div className="page-card" ref={card} tabIndex={0} role="group" aria-label={`Library card of ${owner}`} style={at({ ...pages.card, height: pages.pocket.top - pages.card.top })}>
            <header>
              <span dir="auto">{surnames(book.authors) || 'Unknown author'}</span>
              <strong dir="auto">{book.title}</strong>
            </header>
            <div className="page-columns" aria-hidden>
              <span>Date read</span>
              <span>Rating</span>
            </div>
            <div className="page-lines">
              <ol ref={list} data-rules data-clip aria-label="Reads">
                {reads.map(({ id, date, rating, review }) => (
                  <li key={id}>
                    <div className="page-line">
                      {date ? <span className="page-date">{dateText(date, 'short')}</span> : <span className="page-undated">No date</span>}
                      {rating && <Numbers rating={rating} />}
                      {review && <p dir="auto">{review}</p>}
                    </div>
                  </li>
                ))}
                {opinion && (
                  <li>
                    <div className="page-line">
                      <NotFinished />
                      {opinion.rating && <Numbers rating={opinion.rating} />}
                      {opinion.review && <p dir="auto">{opinion.review}</p>}
                    </div>
                  </li>
                )}
                {reads.length === 0 && !opinion && <li className="visually-hidden">No reads on this card</li>}
              </ol>
            </div>
            <div className="page-foot">
              {isLong && (
                <button type="button" className="page-foot-words" onClick={long.goOn}>
                  {moreWords(long)}
                </button>
              )}
            </div>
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
              {book.format && <p className="page-status">{formatName(book.format)}</p>}
              {book.ribbon && <p className="page-status">{statusName(book.ribbon)}</p>}
              {book.publisher && <p dir="auto">{book.publisher}</p>}
              <p>{[book.publishDate && dateText(book.publishDate), book.pageCount && `${String(book.pageCount)} pages`].filter(Boolean).join(' · ')}</p>
              {book.isPlaceholder && <p>The catalog has no data about this book.</p>}
            </footer>
          </div>
        </div>
      </div>
      {/* A press beside the book does the same, so only the keyboard and a screen reader need the button (P-081). */}
      <button type="button" className="page-back" inert={isClosing} onClick={onClose}>
        Put back
      </button>
    </div>
  )
}

/** The picture of the text waits until the card comes to rest. */
const REPAINT_MS = 220
