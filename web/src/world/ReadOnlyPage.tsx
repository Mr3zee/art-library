import type { BookView, CrossedOutLineView } from 'art-library-client'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from 'react'
import { t } from '../texts/texts.ts'
import { RULE_SHARE } from './books/inkPainter.ts'
import { NOTE_CORNER_MM, noteSheets, signSheet } from './books/noteShape.ts'
import { pagesOf, type Sheet, type Spread } from './books/spread.ts'
import { dateText, formatName, statusName, surnames } from './books/text.ts'
import type { Engine } from './Engine.ts'
import { Bookplate } from './papers/Bookplate.tsx'
import { StillCrossedLine } from './papers/CrossedLine.tsx'
import { NotFinished, Numbers } from './papers/EntryForm.tsx'
import { PrivateNote, type NoteHandle, type NoteState } from './papers/PrivateNote.tsx'
import { moreWords, useWholeLines } from './papers/useWholeLines.ts'
import { foldedLines, linesOfCard } from './papers/writing.ts'
import { useVisibleLine } from './papers/useVisibleLine.ts'
import { usePlatePlace } from './papers/usePlatePlace.ts'
import { useNight } from './useNight.ts'
import type { PageHandle } from './Page.tsx'
import './page.css'

interface ReadOnlyPageProps {
  ref?: Ref<PageHandle>
  /** `null` without the 3D scene. */
  engine: Engine | null
  book: BookView
  /** `null` for a book without a private note, and for the book of a friend. */
  privateNotes?: string | null
  crossedOutNotes?: readonly CrossedOutLineView[]
  /** The words on the slip in the pocket, for example the name of the crate. */
  sign?: string
  /** The own book of the reader has its bookplate, which can't turn here. */
  hasPlate?: boolean
  /** The name for a screen reader. It says where the book is. */
  label: string
  cardLabel: string
  /** The place of the pages on the screen, or `null` when there is no 3D scene. */
  spread: Spread | null
  pixelRatio: number
  isReading: boolean
  isClosing: boolean
  onClose: () => void
}

/** CSS pixels for one millimeter without the 3D scene. */
const PLAIN_SCALE = 2
const mm = (value: number) => `calc(var(--mm) * ${value.toFixed(3)})`

/**
 * An open book that nobody can change: the same pages as `Page`, without a field, a stamp, or a ribbon to pull. It gets no view model that
 * changes a book, so no later change of `Page` can bring a control in here.
 */
export function ReadOnlyPage({ ref, engine, book, privateNotes = null, crossedOutNotes = NO_LINES, sign, hasPlate = false, label, cardLabel, spread, pixelRatio, isReading, isClosing, onClose }: ReadOnlyPageProps) {
  const root = useRef<HTMLDivElement>(null)
  const ink = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const note = useRef<NoteHandle>(null)
  const isNight = useNight(engine)
  const lines = linesOfCard(book, false)
  const [folded, setFolded] = useState(() => foldedLines(lines))
  /** The crossed-out line that shows its complete text. */
  const [openLine, setOpenLine] = useState<string | null>(null)
  const toggle = (id: string) => { setOpenLine(openLine === id ? null : id) }
  const long = useWholeLines(list, `${book.itemId} ${openLine ?? ''} ${String(folded.size)}`)
  useVisibleLine(list, '.crossed[data-open="true"]', openLine ?? '')
  const isLong = long.isAbove || long.isBelow
  const hasScene = spread !== null
  const { scale = 0, x: left = 0, y: top = 0 } = spread ?? {}
  const [isNoteOut, setIsNoteOut] = useState(false)
  const [noteState, setNoteState] = useState<NoteState>('in')
  const notesDraft = isNoteOut && !isClosing ? { text: privateNotes ?? '', isSaving: false } : null
  /** The note moves over the pages, so the 3D scene must have their text. */
  const isCovered = hasScene && noteState === 'moving'

  const paint = () => {
    if (!ink.current || !engine) return
    engine.pulled.paintInk(ink.current, pixelRatio)
  }
  const latestPaint = useRef(paint)
  useLayoutEffect(() => {
    latestPaint.current = paint
  })
  useImperativeHandle(ref, () => ({
    dismiss: () => {
      if (openLine !== null) {
        setOpenLine(null)
        return true
      }
      if (!isNoteOut) return false
      setIsNoteOut(false)
      return true
    },
    paint: () => {
      paint()
      note.current?.paint()
    },
  }))
  useLayoutEffect(() => {
    const { current } = ink
    if (!current || !hasScene) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const repaint = () => {
      clearTimeout(timer)
      timer = setTimeout(() => { latestPaint.current() }, REPAINT_MS)
    }
    // The first picture must be there before the first frame.
    latestPaint.current()
    current.addEventListener('scroll', repaint, true)
    return () => {
      clearTimeout(timer)
      current.removeEventListener('scroll', repaint, true)
    }
  }, [book, hasScene, scale, left, top, pixelRatio, isNight, isLong, noteState, openLine, folded])
  useLayoutEffect(() => {
    engine?.pulled.setLayer(root.current)
    return () => {
      engine?.pulled.setLayer(null)
    }
  }, [engine])
  // The engine changes from the elements to their picture in one frame, so the picture must be ready.
  useLayoutEffect(() => {
    if (isCovered) latestPaint.current()
    engine?.pulled.setCovered(isCovered, false)
  }, [engine, isCovered])
  useEffect(() => {
    card.current?.focus({ preventScroll: true })
    // The focus stays in the book.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const stops = [...(root.current?.querySelectorAll<HTMLElement>('[tabindex="0"], button:enabled') ?? [])].filter((stop) => !stop.closest('[inert]') && getComputedStyle(stop).visibility !== 'hidden')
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
  const [platePlace, titlePage] = usePlatePlace(pages, scale, true)
  const at = (sheet: Sheet): CSSProperties => ({ left: mm(sheet.left + pages.width), top: mm(sheet.top), width: mm(sheet.width), height: mm(sheet.height) })
  const place: CSSProperties = spread ? { left: left - pages.width * scale, top, width: mm(pages.width * 2), height: mm(pages.height) } : {}
  const freePart = hasScene && noteState !== 'in' ? around(noteSheets(pages).open) : undefined
  return (
    <div
      ref={root}
      className="page"
      role="dialog"
      aria-label={label}
      data-scale
      data-ready={isReading || !hasScene}
      data-night={isNight}
      data-plain={!hasScene}
      style={{ ...place, '--mm': `${String(spread?.scale ?? PLAIN_SCALE)}px`, '--rule-share': RULE_SHARE } as CSSProperties}
    >
      <div className="page-text">
        <div ref={ink} className="page-ink" inert={isClosing}>
          <div className="page-card" ref={card} tabIndex={0} role="group" aria-label={cardLabel} style={at({ ...pages.card, height: pages.pocket.top - pages.card.top })}>
            <header>
              <span dir="auto">{surnames(book.authors) || t('page.author.unknown')}</span>
              <strong dir="auto">{book.title}</strong>
            </header>
            <div className="page-columns" aria-hidden>
              <span>{t('page.card.date')}</span>
              <span>{t('page.card.rating')}</span>
            </div>
            <div className="page-lines">
              <ol ref={list} data-rules data-clip aria-label={t('page.card.reads.spoken')}>
                {folded.size > 0 && (
                  <li className="crossed-fold">
                    <button type="button" className="page-free" aria-label={t('book.crossed.fold.spoken', { count: folded.size })} onClick={() => { setFolded(new Set()) }}>
                      {t('book.crossed.fold', { count: folded.size })}
                    </button>
                  </li>
                )}
                {lines.map((line) => line.isCrossed ? (
                  <StillCrossedLine key={line.id} read={line} isOpen={openLine === line.id} isHidden={folded.has(line.id)} onToggle={() => { toggle(line.id) }} />
                ) : (
                  <li key={line.id}>
                    <div className="page-line">
                      {line.kind === 'opinion' ? <NotFinished /> : line.date ? <span className="page-date">{dateText(line.date, 'short')}</span> : <span className="page-undated">{t('page.card.no-date')}</span>}
                      {line.rating && <Numbers rating={line.rating} />}
                      {line.text && <p dir="auto">{line.text}</p>}
                    </div>
                  </li>
                ))}
                {lines.length === 0 && <li className="visually-hidden">{t('page.card.no-reads.spoken')}</li>}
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
            <span>{t('page.pocket')}</span>
          </div>
          {sign && <p className="page-sign" style={at({ ...signSheet(pages), height: NOTE_CORNER_MM })}>{sign}</p>}
          <div
            ref={titlePage}
            className="page-title"
            inert={noteState !== 'in'}
            style={{ ...at({ left: 0, top: 0, width: pages.width, height: pages.height }), ...(freePart ? { clipPath: freePart } : {}) }}
          >
            <header>
              <p className="page-authors" dir="auto">{book.authors.join(', ')}</p>
              <h2 dir="auto" data-long={book.title.length > 40} data-clip>{book.title}</h2>
              {book.subtitle && <p dir="auto">{book.subtitle}</p>}
            </header>
            <footer>
              {book.format && <p>{formatName(book.format)}</p>}
              {book.ribbon && <p className="page-status">{statusName(book.ribbon)}</p>}
              {book.publisher && <p dir="auto">{book.publisher}</p>}
              <p>{[book.publishDate && dateText(book.publishDate), book.pageCount && t('book.pages', { count: book.pageCount })].filter(Boolean).join(' · ')}</p>
              {book.isPlaceholder && <p>{t('page.no-data')}</p>}
            </footer>
          </div>
        </div>
      </div>
      {hasPlate && (
        <Bookplate
          engine={hasScene ? engine : null}
          book={book}
          pages={pages}
          place={platePlace}
          scale={scale}
          pixelRatio={pixelRatio}
          isNight={isNight}
          isInert={isClosing}
          isCovered={isCovered || isClosing}
          clipPath={freePart}
        />
      )}
      {(privateNotes !== null || crossedOutNotes.length > 0) && (
        <PrivateNote
          ref={note}
          engine={hasScene ? engine : null}
          view={{ notesDraft, privateNotes, crossedOutNotes: [...crossedOutNotes] }}
          model={null}
          onOpen={() => { setIsNoteOut(true) }}
          onFold={() => { setIsNoteOut(false) }}
          pages={pages}
          at={at}
          pixelRatio={pixelRatio}
          canOpen={(isReading || !hasScene) && !isClosing}
          isClosing={isClosing}
          isToolBusy={false}
          isRubberAway
          crossed={null}
          openKey={openLine}
          onToggle={toggle}
          isInert={isClosing}
          isCovered={isCovered}
          onState={setNoteState}
        />
      )}
      {/* A press beside the book does the same, so only the keyboard and a screen reader need the button (P-081). */}
      <button type="button" className="page-back" inert={isClosing} onClick={onClose}>
        {t('page.put-back')}
      </button>
    </div>
  )
}

/** The page without the part under the private note, because the text is over the 3D scene. */
function around({ left, top, width, height }: Sheet): string {
  const [x1, y1, x2, y2] = [left, top, left + width, top + height].map(mm)
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${[[x1, y1], [x1, y2], [x2, y2], [x2, y1], [x1, y1]].map((each) => each.join(' ')).join(', ')}, 0 0)`
}

const NO_LINES: readonly CrossedOutLineView[] = []

/** The picture of the text waits until the card comes to rest. */
const REPAINT_MS = 220
