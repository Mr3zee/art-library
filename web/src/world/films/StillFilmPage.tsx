import type { BookView, CrossedOutLineView } from 'art-library-client'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import { Bookplate, type PlateHandle } from '../papers/Bookplate.tsx'
import { CardWordsContext, FILM_WORDS } from '../papers/cardKind.ts'
import { partAround } from '../papers/partAround.ts'
import { PrivateNote, type NoteHandle, type NoteState } from '../papers/PrivateNote.tsx'
import { StillLines } from '../papers/StillLines.tsx'
import { useVisibleLine } from '../papers/useVisibleLine.ts'
import { useWholeLines } from '../papers/useWholeLines.ts'
import { foldedLines, linesOfCard } from '../papers/writing.ts'
import { useNight } from '../useNight.ts'
import { tabStops, type PageHandle } from '../usePages.ts'
import { CARD, planCan } from './canPlan.ts'
import { CopyStamps, FilmHead } from './FilmHead.tsx'
import { FILM_PRINT, LABEL_PLACE } from './filmLabel.ts'
import { at, filmLayer } from './filmLayer.ts'
import { FILM_FOOT, filmNote } from './filmSheets.ts'
import { filmStatus } from './filmText.ts'
import '../page.css'
import './film.css'

interface StillFilmPageProps {
  ref: Ref<PageHandle>
  engine: Engine | null
  film: BookView
  privateNotes: string | null
  crossedOutNotes: readonly CrossedOutLineView[]
  hasScene: boolean
  screen: { width: number; height: number }
  pixelRatio: number
  isReading: boolean
  isClosing: boolean
  onClose: () => void
}

const REPAINT_MS = 220
/** The papers of a film that lies in the crate (P-124). They get no view model, so no later change can bring a control in here. */
export function StillFilmPage({ ref, engine, film, privateNotes, crossedOutNotes, hasScene, screen, pixelRatio, isReading, isClosing, onClose }: StillFilmPageProps) {
  const root = useRef<HTMLDivElement>(null)
  const ink = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const label = useRef<PlateHandle>(null)
  const note = useRef<NoteHandle>(null)
  const isNight = useNight(engine)
  const lines = linesOfCard(film, false)
  const [folded, setFolded] = useState(() => foldedLines(lines))
  const [openLine, setOpenLine] = useState<string | null>(null)
  const [isNoteOut, setIsNoteOut] = useState(false)
  const [noteState, setNoteState] = useState<NoteState>('in')
  const long = useWholeLines(list, `${film.itemId} ${openLine ?? ''} ${String(folded.size)}`)
  useVisibleLine(list, '.crossed[data-open="true"]', openLine ?? '')
  const toggle = (id: string) => { setOpenLine(openLine === id ? null : id) }
  const status = filmStatus(film)
  const plan = planCan(screen.width, screen.height)
  const sheets = filmNote(plan)
  const isCovered = hasScene && noteState === 'moving'
  const isUnderNote = noteState !== 'in' && sheets.open.left >= 0

  const paint = () => {
    if (ink.current && engine) engine.pulled.paintInk(ink.current, pixelRatio)
  }
  const latestPaint = useRef(paint)
  useLayoutEffect(() => {
    latestPaint.current = paint
  })
  useImperativeHandle(ref, () => ({
    dismiss: () => {
      if (openLine !== null) setOpenLine(null)
      else if (isNoteOut) setIsNoteOut(false)
      else return false
      return true
    },
    paint: () => {
      paint()
      label.current?.paint()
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
    latestPaint.current()
    current.addEventListener('scroll', repaint, true)
    return () => {
      clearTimeout(timer)
      current.removeEventListener('scroll', repaint, true)
    }
  }, [film, hasScene, screen, pixelRatio, isNight, long.isAbove, long.isBelow, noteState, openLine, folded])
  useLayoutEffect(() => {
    engine?.pulled.setLayer(root.current)
    return () => { engine?.pulled.setLayer(null) }
  }, [engine])
  useLayoutEffect(() => {
    if (isCovered) latestPaint.current()
    engine?.pulled.setCovered(isCovered, false)
  }, [engine, isCovered])
  useEffect(() => {
    card.current?.focus({ preventScroll: true })
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const stops = tabStops().filter((stop) => getComputedStyle(stop).visibility !== 'hidden')
      const current = stops.findIndex((stop) => stop === document.activeElement)
      stops.at((current < 0 ? 0 : current + (event.shiftKey ? -1 : 1)) % stops.length)?.focus({ preventScroll: true })
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => { window.removeEventListener('keydown', onKeyDown) }
  }, [])

  return (
    <CardWordsContext value={FILM_WORDS}>
      <div ref={root} className="page film-page" role="dialog" aria-label={t('film.crated.spoken', { title: film.title })} data-scale data-ready={isReading || !hasScene} data-night={isNight} data-plain={!hasScene} style={filmLayer(plan)}>
        <div className="page-text">
          <div ref={ink} className="page-ink" inert={isClosing}>
            <div
              ref={card}
              className="page-card film-card"
              tabIndex={0}
              role="group"
              aria-label={t('film.card.name.spoken')}
              inert={isUnderNote}
              style={{ ...at({ left: 0, top: 0, width: CARD.width, height: FILM_FOOT.top }), visibility: isUnderNote && hasScene && noteState === 'out' ? 'hidden' : undefined }}
            >
              <FilmHead film={film} hasLabel={hasScene}>{film.media.length > 0 && <CopyStamps media={film.media} onStamp={null} />}</FilmHead>
              {status && <p className="visually-hidden">{t('film.card.on-leader.spoken', { status })}</p>}
              <StillLines lines={lines} list={list} openLine={openLine} onToggle={toggle} folded={folded} onUnfold={() => { setFolded(new Set()) }} long={long} hasShortRating />
            </div>
          </div>
        </div>
        <Bookplate
          ref={label}
          engine={hasScene ? engine : null}
          item={film}
          print={FILM_PRINT}
          page={CARD}
          place={LABEL_PLACE}
          scale={plan.unit}
          pixelRatio={pixelRatio}
          isNight={isNight}
          isInert={isClosing || isUnderNote}
          isCovered={isCovered || isClosing}
          clipPath={hasScene && noteState !== 'in' ? partAround(sheets.open) : undefined}
        />
        <PrivateNote
          ref={note}
          engine={hasScene ? engine : null}
          view={{ notesDraft: isNoteOut && !isClosing ? { text: privateNotes ?? '', isSaving: false, problem: null, remaining: null } : null, privateNotes, crossedOutNotes }}
          model={null}
          onOpen={() => { setIsNoteOut(true) }}
          onFold={() => { setIsNoteOut(false) }}
          sheets={sheets}
          corner={sheets.folded.height}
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
        <button type="button" className="page-back" inert={isClosing} onClick={onClose}>
          {t('page.put-back')}
        </button>
      </div>
    </CardWordsContext>
  )
}
