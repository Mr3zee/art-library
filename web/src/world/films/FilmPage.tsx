import type { OpenFilmView, OpenFilmViewModel } from 'art-library-client'
import { useRef, useState, type Ref } from 'react'
import { playSound } from '../../sound/player.ts'
import { say, t } from '../../texts/texts.ts'
import type { Sheet } from '../books/spread.ts'
import { localDay } from '../dates.ts'
import type { Engine } from '../Engine.ts'
import { Bookplate, type PlateHandle } from '../papers/Bookplate.tsx'
import { CardLines } from '../papers/CardLines.tsx'
import { CardWordsContext, FILM_WORDS, type CardModel, type CardState } from '../papers/cardKind.ts'
import { createCrossedLines } from '../papers/crossedLines.ts'
import { InkPad } from '../papers/InkPad.tsx'
import { partAround } from '../papers/partAround.ts'
import { PrivateNote } from '../papers/PrivateNote.tsx'
import { RibbonCard } from '../papers/RibbonCard.tsx'
import { FILM_STATUS_WORDS } from '../papers/statusWords.ts'
import { useRubbing } from '../papers/useRubbing.ts'
import { usePages, type PageHandle } from '../usePages.ts'
import { CARD, planCan } from './canPlan.ts'
import { CopyStamps, FilmHead } from './FilmHead.tsx'
import { FILM_PRINT } from './filmLabel.ts'
import { at, filmLayer } from './filmLayer.ts'
import { FILM_FOOT, FILM_TABLE_WORD, filmNote, LABEL_PLACE } from './filmSheets.ts'
import { filmStatus } from './filmText.ts'
import { POSTER } from './canForm.ts'
import type { TableScript } from './roomTable.ts'
import { WithLightTable, type CardOfTable } from './WithLightTable.tsx'
import '../page.css'
import './film.css'

interface FilmPageProps {
  ref: Ref<PageHandle>
  engine: Engine | null
  view: OpenFilmView
  card: CardState
  model: OpenFilmViewModel
  /** The same view model with the names of the papers, see `modelOfFilm`. */
  papers: CardModel
  hasScene: boolean
  screen: { width: number; height: number }
  pixelRatio: number
  isReading: boolean
  isClosing: boolean
  onClose: () => void
  onCorrect: (itemId: string) => void
  /** The light table of the room, or `null`. */
  lightTable: TableScript | null
}

interface FilmCardPageProps extends Omit<FilmPageProps, 'lightTable'> {
  table: Pick<CardOfTable, 'word' | 'open'>
}

/** The papers of the open can, or the light table with the poster. */
export function FilmPage({ ref, lightTable, ...film }: FilmPageProps) {
  return (
    <WithLightTable ref={ref} item={film.card.item} engine={film.hasScene ? film.engine : null} roomTable={lightTable} isClosing={film.isClosing}>
      {({ ref, isAway, ...table }) => <FilmCardPage {...film} ref={ref} isClosing={film.isClosing || isAway} table={table} />}
    </WithLightTable>
  )
}

/** The papers of the open can: the inspection card with its lines and its label for friends, the private note, and the leader with the status. */
function FilmCardPage({ ref, engine, view, card: state, model, papers, hasScene, screen, pixelRatio, isReading, isClosing, onClose, onCorrect, table }: FilmCardPageProps) {
  const plan = planCan(screen.width, screen.height)
  const { card: place, unit, leader, lid } = plan
  const { item: film, shelfOnlyReason } = state
  const label = useRef<PlateHandle>(null)
  const [isLabelTurning, setIsLabelTurning] = useState(false)
  const {
    refs: { ink, root, card, ribbon, note }, isWhole, isNight, paint, isWriting, isWritingNote, isChoosing, setIsChoosing, canChoose, closeCard, setIsCardThere, isRefused, setIsRefused,
    isStampBusy, rubber, isCovered, openLine, setOpenLine, closeLine, noteState, setNoteState, stamp, ratingStamp,
  } = usePages({ ref, engine, card: state, model: papers, spread: hasScene ? { x: place.left, y: place.top, scale: unit } : null, pixelRatio, isReading, isClosing,
    isPartMoving: isLabelTurning, paintPart: () => label.current?.paint(),
  })
  const onWindow = ({ left, top, width, height }: Sheet) => ({ left: place.left + left * unit, top: place.top + top * unit, width: width * unit, height: height * unit })
  const foot = onWindow(FILM_FOOT)
  const sheets = filmNote(plan)
  const openNote = onWindow(sheets.open)
  const tool = { engine: hasScene ? engine : null, unit }
  const cardRubbing = useRubbing({ ...tool, rest: { x: foot.left + foot.width * 0.84, y: foot.top + foot.height * 0.55 }, holdsPad: true, onRub: paint })
  const noteRubbing = useRubbing({ ...tool, rest: { x: openNote.left + unit * 15, y: openNote.top + unit * 7.5 }, holdsPad: false, onRub: () => note.current?.paint() })
  const crossedOnCard = createCrossedLines(openLine, state.rubbingId, cardRubbing, setOpenLine)
  const crossedOnNote = createCrossedLines(openLine, state.rubbingId, noteRubbing, setOpenLine)
  const askForStatus = () => {
    if (shelfOnlyReason) {
      setIsRefused(true)
      return
    }
    if (note.current?.putBack() === false) return
    engine?.pulled.pullRibbon()
    setIsChoosing(true)
  }
  const status = filmStatus(film)
  const mm = (2 * lid.radius) / film.heightMm
  const poster = { width: POSTER.width * mm, height: POSTER.height * mm }
  /** In a high window, the open note lies on the card. */
  const isUnderNote = noteState !== 'in' && sheets.open.left >= 0
  const venue = state.entry?.venue ?? null
  const isInert = isChoosing || isClosing
  return (
    <CardWordsContext value={FILM_WORDS}>
      <div
        ref={root}
        className="page film-page"
        role="dialog"
        aria-label={film.title}
        data-scale
        data-ready={isReading || !hasScene}
        data-night={isNight}
        data-plain={!hasScene}
        // A press beside the open note folds it, and a press beside an open crossed-out line closes the line.
        onClick={({ target }) => {
          if (target instanceof Element && !target.closest('.crossed')) closeLine()
          if (isWritingNote && target instanceof Element && !target.closest('.page-card, .note-layer, button')) note.current?.putBack()
        }}
        style={filmLayer(plan)}
      >
        <div className="page-text">
          <div ref={ink} className="page-ink" inert={isInert}>
            <div
              ref={card}
              className="page-card film-card"
              tabIndex={0}
              role="group"
              aria-label={t('film.card.name.spoken')}
              inert={isUnderNote}
              style={{ ...at({ left: 0, top: 0, width: CARD.width, height: FILM_FOOT.top }), visibility: isUnderNote && hasScene && noteState === 'out' ? 'hidden' : undefined }}
            >
              <FilmHead film={film} hasLabel={hasScene} {...(film.isManual ? { onCorrect: () => { note.current?.putBack(); onCorrect(film.itemId) } } : {})}>
                <CopyStamps
                  media={view.media}
                  onStamp={(medium, isOwned, element) => {
                    model.setMedium(medium, isOwned)
                    if (isOwned) stamp('format')(element)
                    else playSound('paper')
                  }}
                />
              </FilmHead>
              <CardLines
                card={state}
                model={papers}
                stamp={ratingStamp}
                crossed={crossedOnCard}
                hasShortRating
                venues={
                  <div className="entry-row film-venues" role="group" aria-label={t('film.venue.spoken')}>
                    <span className="entry-hint">{t('film.venue.hint')}</span>
                    {view.venues.map(({ value, name }) => (
                      <button
                        key={value}
                        type="button"
                        className="film-stamp"
                        aria-pressed={venue === value}
                        data-set={venue === value}
                        onClick={({ currentTarget }) => {
                          model.chooseVenue(venue === value ? null : value)
                          if (venue === value) playSound('paper')
                          else stamp('format')(currentTarget)
                        }}
                      >
                        {say(name)}
                      </button>
                    ))}
                  </div>
                }
                offer={
                  isRefused && shelfOnlyReason ? (
                    <p className="page-note" role="status">{shelfOnlyReason}</p>
                  ) : view.card?.offersFinish ? (
                    <button type="button" className="page-foot-words film-today" onClick={() => { playSound('pen'); model.finishToday(localDay(new Date())) }}>
                      {say(view.card.finishTodayLabel)}
                    </button>
                  ) : null
                }
              />
            </div>
            {hasScene && !isWriting && table.word && <div className="light-on-card" style={at(FILM_TABLE_WORD)}>{table.word}</div>}
          </div>
        </div>
        <Bookplate
          ref={label}
          engine={hasScene ? engine : null}
          item={film}
          print={FILM_PRINT}
          page={CARD}
          place={isWhole ? LABEL_PLACE : null}
          scale={unit}
          pixelRatio={pixelRatio}
          isNight={isNight}
          isInert={isInert || isUnderNote || noteState === 'moving'}
          isCovered={isCovered || isClosing}
          clipPath={hasScene && noteState !== 'in' ? partAround(sheets.open) : undefined}
          onTurn={() => { model.setHidden(!film.isHidden) }}
          onTurning={setIsLabelTurning}
        />
        <PrivateNote
          ref={note}
          engine={hasScene ? engine : null}
          view={state}
          model={papers}
          sheets={sheets}
          corner={sheets.folded.height}
          at={at}
          pixelRatio={pixelRatio}
          canOpen={(isReading || !hasScene) && !isClosing}
          isClosing={isClosing}
          isToolBusy={isStampBusy || isLabelTurning || !rubber.isAway}
          isRubberAway={rubber.isAway}
          crossed={crossedOnNote}
          isInert={isInert}
          isCovered={isCovered}
          onState={setNoteState}
        />
        <button
          ref={ribbon}
          type="button"
          className="film-leader"
          aria-label={status ? t('film.card.on-leader.spoken', { status }) : t('film.card.no-status.spoken')}
          aria-haspopup="dialog"
          aria-expanded={isChoosing}
          inert={isInert}
          style={{ left: leader.left - place.left + CARD.width * unit, top: leader.top - place.top, width: leader.width, height: leader.height }}
          onClick={askForStatus}
        >
          {!hasScene && (status || t('film.card.no-status.spoken'))}
        </button>
        {!hasScene && table.word && <span inert={isInert}>{table.word}</span>}
        {/* The word on the card does the same, so only the pointer needs the poster on the lid. */}
        {hasScene && table.open && (
          <button
            type="button"
            className="film-poster"
            tabIndex={-1}
            aria-hidden
            inert={isInert}
            style={{ left: lid.x - poster.width / 2 - place.left + CARD.width * unit, top: lid.y - poster.height / 2 - place.top, ...poster }}
            onClick={table.open}
          />
        )}
        {/* A press beside the can does the same, so only the keyboard and a screen reader need the button (P-081). */}
        <button type="button" className="page-back" inert={isInert} onClick={() => { note.current?.putBack(); onClose() }}>
          {t('page.put-back')}
        </button>
      </div>
      {engine && hasScene && <InkPad engine={engine} stamp={ratingStamp} isOpen={isWriting && isReading && !rubber.holdsPad} pocket={foot} unit={unit} />}
      <RibbonCard
        engine={hasScene ? engine : null}
        wing="VIDEO"
        words={FILM_STATUS_WORDS}
        isOpen={canChoose}
        view={state}
        model={papers}
        rect={onWindow({ left: CARD.width * 0.03, top: 1.5, width: CARD.width * 0.94, height: CARD.height - 5 })}
        unit={unit}
        onClose={closeCard}
        onGone={() => { setIsCardThere(false) }}
      />
    </CardWordsContext>
  )
}
