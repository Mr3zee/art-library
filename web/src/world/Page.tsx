import type { BookView, OpenBookView, OpenBookViewModel } from 'art-library-client'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from 'react'
import { RULE_SHARE } from './books/inkPainter.ts'
import { noteSheets } from './books/noteShape.ts'
import { pagesOf, type Sheet, type Spread } from './books/spread.ts'
import { dateText, statusName } from './books/text.ts'
import type { Engine } from './Engine.ts'
import { Bookplate, type PlateHandle } from './papers/Bookplate.tsx'
import { FormatStamp } from './papers/FormatStamp.tsx'
import { InkPad } from './papers/InkPad.tsx'
import { LibraryCard } from './papers/LibraryCard.tsx'
import { createCrossedLines } from './papers/crossedLines.ts'
import { NO_RUBBER } from './papers/RubberTool.ts'
import type { StampFoot } from './papers/StampTool.ts'
import { useRatingStamp } from './papers/useRatingStamp.ts'
import { useRubbing } from './papers/useRubbing.ts'
import { PrivateNote, type NoteHandle, type NoteState } from './papers/PrivateNote.tsx'
import { RibbonCard } from './papers/RibbonCard.tsx'
import { usePlatePlace } from './papers/usePlatePlace.ts'
import { useNight } from './useNight.ts'
import { tokens } from '../design/design.ts'
import { t } from '../texts/texts.ts'
import './page.css'

/** The picture of the text waits until the reader stops to write. */
const REPAINT_MS = 220
/** The ink of the stamp has its color a moment after the start of its animation. */
const LANDED_MS = 34
/** The first picture of a shut book. The cover needs at least 400 ms before it opens. */
const FIRST_PAINT_MS = 60

/** What the room can ask from the open book. */
export interface PageHandle {
  /**
   * Closes the innermost thing in the book: the ribbon card, the stamps, the crossed-out line, or the line or the private
   * note that the user writes.
   *
   * @param isKey the Escape key. A press beside the book keeps the line for the next time.
   * @returns `false` when there was nothing to close
   */
  dismiss: (isKey: boolean) => boolean
  /** Draws the picture of the text now, before the book moves. */
  paint: () => void
}

interface PageProps {
  ref: Ref<PageHandle>
  engine: Engine | null
  book: BookView
  view: OpenBookView
  model: OpenBookViewModel
  /** The place of the pages on the screen, or `null` when there is no 3D scene. */
  spread: Spread | null
  pixelRatio: number
  /** The book lies open in front of the reader. */
  isReading: boolean
  /** The book goes back. Its text stays as it is until then. */
  isClosing: boolean
  onClose: () => void
}

/** What the Tab key reaches. */
const FOCUSABLE = ['[tabindex="0"]', 'a[href]', ...['button', 'input', 'select', 'textarea', '[contenteditable]'].map((each) => `${each}:not(:disabled, [tabindex="-1"])`)].join()

/** The elements that the Tab key goes through while a book is open: the book, its papers, and the slip. */
function tabStops(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('.page, .paper')]
    .flatMap((layer) => [...layer.querySelectorAll<HTMLElement>(FOCUSABLE)])
    .filter((stop) => !stop.closest('[inert], [hidden]'))
}

/**
 * The text of the open book. The elements are over the pages of the 3D scene all the time, and they take their places
 * from the same numbers. They are visible when the book is at rest. While it moves, the pages have a picture of them.
 */
export function Page({ ref, engine, book, view, model, spread, pixelRatio, isReading, isClosing, onClose }: PageProps) {
  const ink = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const ribbon = useRef<HTMLButtonElement>(null)
  const note = useRef<NoteHandle>(null)
  const plate = useRef<PlateHandle>(null)
  const hasScene = spread !== null
  const isPainted = useRef(false)
  /** The title page comes one frame after the card: the first layout of both is too much for one frame of a slow computer. */
  const [isWhole, setIsWhole] = useState(() => !hasScene || !engine?.pulled.isShut)
  const isNight = useNight(engine)
  const [isChoosing, setIsChoosing] = useState(false)
  const [isStamping, setIsStamping] = useState(false)
  const [isRefused, setIsRefused] = useState(false)
  /** The ribbon card or the stamp is over the pages, so the 3D scene must have the text. */
  const [isCardThere, setIsCardThere] = useState(false)
  const [isStampBusy, setIsStampBusy] = useState(false)
  const [isPlateTurning, setIsPlateTurning] = useState(false)
  const [rubber, setRubber] = useState(NO_RUBBER)
  /** The crossed-out line that shows its complete text. */
  const [openLine, setOpenLine] = useState<string | null>(null)
  const [noteState, setNoteState] = useState<NoteState>('in')
  // The ribbon card comes when the note is back in its pocket, and the bookplate lies on its page.
  const canChoose = isChoosing && (isReading || !hasScene) && noteState === 'in' && !isPlateTurning
  if (canChoose && !isCardThere) setIsCardThere(true)
  const isCovered = hasScene && (isCardThere || isStampBusy || rubber.isBusy || noteState === 'moving')
  const isNoteCovered = hasScene && rubber.isBusy && !rubber.holdsPad
  const { entry, notesDraft, statusDraft, shelfOnlyReason } = view
  const isWriting = !!entry && !entry.isSaving
  const isWritingNote = !!notesDraft && !notesDraft.isSaving

  const paint = () => {
    if (!ink.current || !engine) return
    engine.pulled.paintInk(ink.current, pixelRatio)
    isPainted.current = true
  }
  const closeCard = () => {
    setIsChoosing(false)
  }
  const closeLine = () => {
    if (openLine === null) return
    setOpenLine(null)
    model.leaveLine()
  }
  // The book is active again only after the render that closes the card.
  const wasChoosing = useRef(false)
  useEffect(() => {
    if (wasChoosing.current && !isChoosing) ribbon.current?.focus({ preventScroll: true })
    wasChoosing.current = isChoosing
  }, [isChoosing])
  useImperativeHandle(ref, () => ({
    dismiss: (isKey) => {
      if (isChoosing) {
        if (statusDraft && isKey) model.cancelStatus()
        else closeCard()
      } else if (isStamping) setIsStamping(false)
      else if (isKey && view.rubbingId) model.leaveLine()
      else if (isKey && openLine !== null) closeLine()
      else if (isWritingNote && (!isKey || !isWriting || document.activeElement?.closest('.note-layer'))) note.current?.putBack()
      else if (isWriting && isKey) model.cancelEntry()
      else return false
      return true
    },
    paint: () => {
      paint()
      plate.current?.paint()
      note.current?.paint()
    },
  }))

  // An open book needs the first picture before the first frame. A shut one gets it from the effect below: the page itself is work enough for a frame.
  const scale = spread?.scale ?? 0
  const spreadX = spread?.x ?? 0
  const spreadY = spread?.y ?? 0
  const latestPaint = useRef(paint)
  useLayoutEffect(() => {
    latestPaint.current = paint
    if (hasScene && isWhole && !isPainted.current && !engine?.pulled.isShut) paint()
  })
  useEffect(() => {
    if (isWhole) return
    const request = requestAnimationFrame(() => {
      setIsWhole(true)
    })
    return () => {
      cancelAnimationFrame(request)
    }
  }, [isWhole])
  useEffect(() => {
    const { current } = ink
    if (!hasScene || !isWhole || !current) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const repaint = ({ type }: { type?: string } = {}) => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        latestPaint.current()
      }, !isCovered ? REPAINT_MS : type === 'animationstart' ? LANDED_MS : 0)
    }
    if (isPainted.current || !engine?.pulled.isShut) repaint()
    else timer = setTimeout(() => { latestPaint.current() }, FIRST_PAINT_MS)
    const observer = new MutationObserver(() => {
      repaint()
    })
    observer.observe(current, { subtree: true, childList: true, characterData: true, attributes: true })
    // A field changes its value without a change of the elements.
    for (const name of ['input', 'scroll', 'animationstart', 'animationend', 'transitionend']) current.addEventListener(name, repaint, true)
    return () => {
      clearTimeout(timer)
      observer.disconnect()
      for (const name of ['input', 'scroll', 'animationstart', 'animationend', 'transitionend']) current.removeEventListener(name, repaint, true)
    }
  }, [engine, scale, spreadX, spreadY, pixelRatio, hasScene, isWhole, isCovered, isNight])

  useEffect(() => {
    engine?.stamp.listen(setIsStampBusy)
    engine?.rubber.listen(setRubber)
    return () => {
      engine?.stamp.listen(() => undefined)
      engine?.rubber.listen(() => undefined)
      engine?.rubber.withdraw()
    }
  }, [engine])
  useLayoutEffect(() => {
    engine?.pulled.setLayer(root.current)
    return () => {
      engine?.pulled.setLayer(null)
    }
  }, [engine])
  // The rubber goes away before the book moves.
  useLayoutEffect(() => {
    if (isClosing) engine?.rubber.withdraw()
  }, [engine, isClosing])
  // The engine changes from the elements to their picture in one frame, so the picture must be ready.
  useLayoutEffect(() => {
    if (isCovered) latestPaint.current()
    engine?.pulled.setCovered(isCovered, isNoteCovered)
  }, [engine, isCovered, isNoteCovered])

  useEffect(() => {
    card.current?.focus({ preventScroll: true })
    // The focus stays in the book. The listener is on the window, because a click can remove the focus.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const stops = tabStops()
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

  const stamp = (foot: StampFoot) => (element: HTMLElement) => {
    const { left, top, width, height } = element.getBoundingClientRect()
    engine?.stamp.press(foot, left + width / 2, top + height / 2, scale)
  }
  const ratingStamp = useRatingStamp({
    engine: hasScene ? engine : null,
    model,
    entry: isWriting ? entry : null,
    onPress: (whole) => {
      const number = ink.current?.querySelectorAll<HTMLElement>('.entry .page-rating button')[whole - 1]
      if (number) stamp('rating')(number)
    },
  })
  const askForStatus = () => {
    if (shelfOnlyReason) {
      setIsRefused(true)
      return
    }
    if (note.current?.putBack() === false) return
    engine?.pulled.pullRibbon()
    setIsChoosing(true)
  }
  const pages = pagesOf(book)
  const [platePlace, titlePage] = usePlatePlace(pages, scale, isWhole)
  const at = ({ left, top, width, height }: Sheet): CSSProperties => ({ left: mm(left + pages.width), top: mm(top), width: mm(width), height: mm(height) })
  const place: CSSProperties = spread
    ? { left: spread.x - pages.width * spread.scale, top: spread.y, width: mm(pages.width * 2), height: mm(pages.height) }
    : {}
  const text = { ...pages.card, height: pages.pocket.top - pages.card.top }
  /** The place of a sheet on the window. */
  const onWindow = ({ left, top, width, height }: Sheet) => {
    const { x, y } = spread ?? { x: window.innerWidth / 2, y: window.innerHeight * 0.05 }
    const unit = scale || PLAIN_SCALE
    return { left: x + left * unit, top: y + top * unit, width: width * unit, height: height * unit }
  }
  const pocket = onWindow(pages.pocket)
  const openNote = onWindow(noteSheets(pages).open)
  const tool = { engine: hasScene ? engine : null, unit: scale }
  const cardRubbing = useRubbing({
    ...tool,
    // The folded note is at the left side of the pocket, and the name of the library is in the middle.
    rest: { x: pocket.left + pocket.width * 0.84, y: pocket.top + pocket.height * 0.55 },
    holdsPad: true,
    onRub: paint,
  })
  const noteRubbing = useRubbing({
    ...tool,
    // The free corner of the note, beside its head.
    rest: { x: openNote.left + scale * 15, y: openNote.top + scale * 7.5 },
    holdsPad: false,
    onRub: () => note.current?.paint(),
  })
  const crossedOnCard = createCrossedLines(openLine, view.rubbingId ?? null, cardRubbing, setOpenLine)
  const crossedOnNote = createCrossedLines(openLine, view.rubbingId ?? null, noteRubbing, setOpenLine)
  const ribbonLeft = 0.6
  const freePart = hasScene && noteState !== 'in' ? around(noteSheets(pages).open) : undefined
  return (
    <>
    <div
      ref={root}
      className="page"
      role="dialog"
      aria-label={book.title}
      data-scale
      data-ready={isReading || !hasScene}
      data-night={isNight}
      data-plain={!hasScene}
      // A press on the book beside the open note folds the note. The card stays free for the pen.
      // A press beside an open crossed-out line closes the line.
      onClick={({ target }) => {
        if (target instanceof Element && !target.closest('.crossed')) closeLine()
        if (isWritingNote && target instanceof Element && !target.closest('.page-card, .note-layer, button')) note.current?.putBack()
      }}
      style={{ ...place, '--mm': `${String(spread?.scale ?? PLAIN_SCALE)}px`, '--rule-share': RULE_SHARE } as CSSProperties}
    >
      <div className="page-text">
        <div ref={ink} className="page-ink" inert={isChoosing || isClosing}>
          <div className="page-card" ref={card} tabIndex={0} role="group" aria-label="Library card" style={at(text)}>
            <LibraryCard book={book} view={view} model={model} stamp={ratingStamp} crossed={crossedOnCard} />
          </div>
          <div className="page-pocket" aria-hidden style={at(pages.pocket)}>
            <span>Art Library</span>
          </div>
          <div ref={titlePage} className="page-title" inert={noteState !== 'in'} style={{ ...at({ left: 0, top: 0, width: pages.width, height: pages.height }), ...(freePart ? { clipPath: freePart } : {}), ...(isWhole ? {} : { display: 'none' }) }}>
            <header>
              <p className="page-authors" dir="auto">{book.authors.join(', ')}</p>
              <h2 dir="auto" data-long={book.title.length > 40} data-clip>{book.title}</h2>
              {book.subtitle && <p dir="auto">{book.subtitle}</p>}
            </header>
            <footer>
              <FormatStamp book={book} model={model} isOpen={isStamping} onOpen={setIsStamping} onStamp={stamp('format')} />
              {book.ribbon ? (
                <p className="page-status">{statusName(book.ribbon)}</p>
              ) : (
                <button type="button" className="page-hint" aria-describedby={isRefused ? 'status-reason' : undefined} onClick={askForStatus}>
                  No ribbon yet
                </button>
              )}
              {isRefused && shelfOnlyReason && (
                <p id="status-reason" className="page-note" role="status">
                  {shelfOnlyReason}
                </p>
              )}
              {book.publisher && <p dir="auto">{book.publisher}</p>}
              <p>{[book.publishDate && dateText(book.publishDate), book.pageCount && t('book.pages', { count: book.pageCount })].filter(Boolean).join(' · ')}</p>
              {book.isPlaceholder && <p>The catalog has no data about this book.</p>}
            </footer>
          </div>
          {book.ribbon && (
            <button
              ref={ribbon}
              type="button"
              className="page-ribbon"
              aria-label={`Status: ${statusName(book.ribbon)}`}
              aria-haspopup="dialog"
              aria-expanded={isChoosing}
              style={at({ left: ribbonLeft, top: pages.height * 0.3, width: tokens['size.ribbon'] + 3, height: pages.height * 0.7 + tokens['size.ribbon-drop'] })}
              onClick={askForStatus}
            >
              {!hasScene && 'Change the ribbon'}
            </button>
          )}
        </div>
      </div>
      <Bookplate
        ref={plate}
        engine={hasScene ? engine : null}
        book={book}
        pages={pages}
        place={platePlace}
        scale={scale}
        pixelRatio={pixelRatio}
        isNight={isNight}
        isInert={isChoosing || isClosing || noteState !== 'in'}
        isCovered={isCovered || isClosing}
        clipPath={freePart}
        onTurn={() => { model.setHidden(!book.isHidden) }}
        onTurning={setIsPlateTurning}
      />
      <PrivateNote
        ref={note}
        engine={hasScene ? engine : null}
        view={view}
        model={model}
        pages={pages}
        at={at}
        pixelRatio={pixelRatio}
        canOpen={(isReading || !hasScene) && !isClosing}
        isClosing={isClosing}
        isToolBusy={isStampBusy || isPlateTurning || !rubber.isAway}
        isRubberAway={rubber.isAway}
        crossed={crossedOnNote}
        isInert={isChoosing || isClosing}
        isCovered={isCovered}
        onState={setNoteState}
      />
      {/* A press beside the book does the same, so only the keyboard and a screen reader need the button (P-081). */}
      <button
        type="button"
        className="page-back"
        inert={isChoosing || isClosing}
        onClick={() => {
          note.current?.putBack()
          onClose()
        }}
      >
        Put back
      </button>
    </div>
    {engine && hasScene && <InkPad engine={engine} stamp={ratingStamp} isOpen={isWriting && isReading && !rubber.holdsPad} pocket={pocket} unit={scale} />}
    <RibbonCard
      engine={hasScene ? engine : null}
      isOpen={canChoose}
      view={view}
      model={model}
      rect={onWindow({ left: pages.width * 0.09, top: pages.height * 0.035, width: pages.width * 0.86, height: pages.height * 0.92 })}
      unit={scale || PLAIN_SCALE}
      onClose={closeCard}
      onGone={() => {
        setIsCardThere(false)
      }}
    />
    </>
  )
}

/** CSS pixels for one millimeter without the 3D scene. */
const PLAIN_SCALE = 2

/** The page without the part under the private note, because the text is over the 3D scene. */
function around({ left, top, width, height }: Sheet): string {
  const [x1, y1, x2, y2] = [left, top, left + width, top + height].map(mm)
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${[[x1, y1], [x1, y2], [x2, y2], [x2, y1], [x1, y1]].map((each) => each.join(' ')).join(', ')}, 0 0)`
}

const mm = (value: number) => `calc(var(--mm) * ${value.toFixed(3)})`

