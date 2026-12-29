import type { BookView, OpenSeriesView, OpenSeriesViewModel, SeasonRowView } from 'art-library-client'
import { Fragment, useImperativeHandle, useRef, type ReactNode } from 'react'
import { playSound } from '../../sound/player.ts'
import { formats, say, t } from '../../texts/texts.ts'
import type { Sheet } from '../books/spread.ts'
import { localDay } from '../dates.ts'
import type { Engine } from '../Engine.ts'
import { CardLines } from '../papers/CardLines.tsx'
import { CardWordsContext, SERIES_WORDS, type CardModel, type CardState } from '../papers/cardKind.ts'
import { createCrossedLines } from '../papers/crossedLines.ts'
import { InkPad } from '../papers/InkPad.tsx'
import { PrivateNote } from '../papers/PrivateNote.tsx'
import type { Rect } from '../papers/rect.ts'
import { RibbonCard } from '../papers/RibbonCard.tsx'
import { PAD } from '../papers/StampTool.ts'
import { FILM_STATUS_WORDS } from '../papers/statusWords.ts'
import { useRubbing } from '../papers/useRubbing.ts'
import { usePages, type PageHandle } from '../usePages.ts'
import { CopyStamps } from './FilmHead.tsx'
import { atSeries, seriesLayer } from './filmLayer.ts'
import { CARD_EPISODES, SERIES_FOOT, SERIES_NOTE, SERIES_TABLE_WORD } from './filmSheets.ts'
import { filmStatus } from './filmText.ts'
import { SERIES_CARD } from './seriesPlan.ts'
import { Dial, Rings } from './SeriesStrip.tsx'
import type { TableCard } from './SeriesTable.tsx'
import { DIAL, ringsOf } from './stripPlan.ts'

interface SeriesCardPageProps extends TableCard {
  engine: Engine | null
  view: OpenSeriesView
  card: CardState
  model: OpenSeriesViewModel
  papers: CardModel
  hasScene: boolean
  pixelRatio: number
  onCorrect: (itemId: string) => void
  /** The word that brings the light table, or `null`. The picture is of the series, so the card of a season doesn't show it. */
  tableWord: ReactNode
}

/** The inspection card of a season, or of the complete series: its lines, the private note, and what only one of them has. */
export function SeriesCardPage({ ref, engine, view, row, card: state, model, papers, hasScene, plan, pixelRatio, isReading, isClosing, asksForStatus, onClose, onCorrect, tableWord }: SeriesCardPageProps) {
  const { card: place, unit } = plan
  const { item: series, shelfOnlyReason } = state
  const handle = useRef<PageHandle>(null)
  const {
    refs: { ink, root, card, ribbon, note }, isNight, paint, isWriting, isWritingNote, isChoosing, setIsChoosing, canChoose, closeCard, setIsCardThere, isRefused, setIsRefused,
    isStampBusy, rubber, isCovered, openLine, setOpenLine, closeLine, noteState, setNoteState, stamp, ratingStamp,
  } = usePages({ ref: handle, engine, card: state, model: papers, spread: hasScene ? { x: place.left, y: place.top, scale: unit } : null, pixelRatio, isReading, isClosing, startsChoosing: asksForStatus && !shelfOnlyReason })
  useImperativeHandle(ref, () => ({
    dismiss: (isKey) => handle.current?.dismiss(isKey) ?? false,
    paint: () => handle.current?.paint(),
    leave: () => {
      if (note.current?.putBack() === false) return false
      setIsChoosing(false)
      handle.current?.paint()
      return true
    },
  }))
  const onWindow = ({ left, top, width, height }: Sheet): Rect => ({ left: place.left + left * unit, top: place.top + top * unit, width: width * unit, height: height * unit })
  // The ink pad lies at the right side of the card. Without space there, it lies on the foot, left of the note.
  const air = 3
  const isPadBeside = place.left + (SERIES_CARD.width + PAD.width + 2 * air) * unit <= window.innerWidth
  const padMiddle = isPadBeside ? SERIES_CARD.width + air + PAD.width / 2 : SERIES_NOTE.folded.left - air - PAD.width / 2
  const pocket = onWindow({ left: padMiddle - 84, top: SERIES_FOOT.top, width: 100, height: SERIES_FOOT.height })
  const openNote = onWindow(SERIES_NOTE.open)
  const tool = { engine: hasScene ? engine : null, unit }
  const cardRubbing = useRubbing({ ...tool, rest: { x: pocket.left + pocket.width * 0.84, y: pocket.top + pocket.height * 0.55 }, holdsPad: true, onRub: paint })
  const noteRubbing = useRubbing({ ...tool, rest: { x: openNote.left + unit * 15, y: openNote.top + unit * 7.5 }, holdsPad: false, onRub: () => note.current?.paint() })
  const crossedOnCard = createCrossedLines(openLine, state.rubbingId, cardRubbing, setOpenLine)
  const crossedOnNote = createCrossedLines(openLine, state.rubbingId, noteRubbing, setOpenLine)
  const status = filmStatus(series)
  const isUnderNote = noteState !== 'in'
  const venue = state.entry?.venue ?? null
  const isInert = isChoosing || isClosing
  const title = row ? say(row.title) : series.title
  const askForStatus = () => {
    if (shelfOnlyReason) {
      setIsRefused(true)
      return
    }
    if (note.current?.putBack() === false) return
    setIsChoosing(true)
  }
  return (
    <CardWordsContext value={SERIES_WORDS}>
      <div
        ref={root}
        className="page film-page series-card-page"
        role="dialog"
        aria-label={row ? t('series.card.season.spoken', { season: title, title: series.title }) : t('series.card.spoken', { title })}
        data-scale
        data-ready={isReading || !hasScene}
        data-night={isNight}
        data-plain={!hasScene}
        onClick={({ target }) => {
          if (target instanceof Element && !target.closest('.crossed')) closeLine()
          if (isWritingNote && target instanceof Element && !target.closest('.page-card, .note-layer, button')) note.current?.putBack()
        }}
        style={seriesLayer(plan)}
      >
        <div className="page-text">
          <div ref={ink} className="page-ink" inert={isInert}>
            <div
              ref={card}
              className="page-card film-card series-card"
              tabIndex={0}
              role="group"
              aria-label={title}
              inert={isUnderNote}
              style={{ ...atSeries({ left: 0, top: 0, ...SERIES_CARD }), visibility: isUnderNote && hasScene && noteState === 'out' ? 'hidden' : undefined }}
            >
              <SeriesCardHead series={series} row={row} {...(series.isManual ? { onCorrect: () => { onCorrect(series.itemId) } } : {})} />
              {row ? <Episodes row={row} model={shelfOnlyReason ? null : model} unit={unit} /> : (
                <div className="series-facts">
                  <button ref={ribbon} type="button" className="series-status" aria-haspopup="dialog" aria-expanded={isChoosing} aria-label={status ? t('film.card.on-leader.spoken', { status }) : t('film.card.no-status.spoken')} onClick={askForStatus}>
                    {status || t('series.status.none')}
                  </button>
                  <CopyStamps
                    media={view.media}
                    onStamp={(medium, isOwned, element) => {
                      model.setMedium(medium, isOwned)
                      if (isOwned) stamp('format')(element)
                      else playSound('paper')
                    }}
                  />
                </div>
              )}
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
                  (isRefused || asksForStatus) && shelfOnlyReason ? (
                    <p className="page-note" role="status">{shelfOnlyReason}</p>
                  ) : view.card?.offersFinish ? (
                    <button type="button" className="page-foot-words film-today" onClick={() => { playSound('pen'); model.finishToday(localDay(new Date())) }}>
                      {say(view.card.finishTodayLabel)}
                    </button>
                  ) : row?.offersWatchAgain ? (
                    <button type="button" className="page-foot-words series-again" onClick={() => { playSound('paper'); model.watchAgain(row.number) }}>
                      {t('series.watch-again')}
                    </button>
                  ) : null
                }
              />
            </div>
            {!row && hasScene && !isWriting && !isUnderNote && tableWord && <div className="light-on-card" style={atSeries(SERIES_TABLE_WORD)}>{tableWord}</div>}
          </div>
        </div>
        <PrivateNote
          ref={note}
          engine={hasScene ? engine : null}
          view={state}
          model={papers}
          sheets={SERIES_NOTE}
          corner={SERIES_NOTE.folded.height}
          at={atSeries}
          pixelRatio={pixelRatio}
          canOpen={(isReading || !hasScene) && !isClosing}
          isClosing={isClosing}
          isToolBusy={isStampBusy || !rubber.isAway}
          isRubberAway={rubber.isAway}
          crossed={crossedOnNote}
          isInert={isInert}
          isCovered={isCovered}
          onState={setNoteState}
        />
        {!row && !hasScene && tableWord && <span inert={isInert}>{tableWord}</span>}
        {/* A press beside the card does the same, so only the keyboard and a screen reader need the button (P-081). */}
        <button type="button" className="page-back" inert={isInert} onClick={() => { onClose() }}>{t('series.card.away')}</button>
      </div>
      {engine && hasScene && <InkPad engine={engine} stamp={ratingStamp} isOpen={isWriting && isReading && !isClosing && !rubber.holdsPad} pocket={pocket} unit={unit} />}
      <RibbonCard
        engine={hasScene ? engine : null}
        wing="VIDEO"
        words={FILM_STATUS_WORDS}
        isOpen={canChoose}
        view={state}
        model={papers}
        rect={onWindow({ left: SERIES_CARD.width * 0.1, top: 1.5, width: SERIES_CARD.width * 0.8, height: SERIES_CARD.height - 3 })}
        unit={unit}
        onClose={closeCard}
        onGone={() => { setIsCardThere(false) }}
      />
    </CardWordsContext>
  )
}

interface SeriesCardHeadProps {
  series: BookView
  row: SeasonRowView | null
  /** Opens the index card of the series. Only a record that the reader wrote by hand has it, and the head of another series is plain print. */
  onCorrect?: () => void
}

/** The name of the season or of the series, and what belongs to it. */
export function SeriesCardHead({ series, row, onCorrect }: SeriesCardHeadProps) {
  const isOwn = !row && onCorrect !== undefined
  return (
    // A press on the print does the same as the word in it.
    <header className="series-card-head" {...(isOwn ? { 'data-own': true, onClick: onCorrect } : {})}>
      {row ? <h2>{say(row.title)}</h2> : (
        <div data-original={!!series.originalTitle}>
          <h2 dir="auto" data-clip>{series.title}</h2>
          {series.originalTitle && <small dir="auto" data-clip>{series.originalTitle}</small>}
        </div>
      )}
      {row?.year && <small>{String(row.year)}</small>}
      <div className="series-card-names">
        <span dir="auto" data-clip>{row ? [row.name, series.title].filter(Boolean).join(' · ') : formats().list(series.authors)}</span>
        {isOwn && <button type="button" className="film-correct">{t('catalog.correct')}</button>}
      </div>
    </header>
  )
}

/** The rings of the season on its card. A punch here makes the same hole on the strip. @param model `null` when nobody can change them */
export function Episodes({ row, model, unit }: { row: SeasonRowView; model: OpenSeriesViewModel | null; unit: number }) {
  const { left, top, width, height } = CARD_EPISODES
  const { rings: { count, seen, hasDial } } = row
  const { pitch, rings } = ringsOf({ width, height }, Math.max(count ?? 0, count === null || count === undefined ? seen + 1 : 0), false)
  const share = seen / Math.max(1, count ?? seen)
  const angle = share * 2 * Math.PI - Math.PI / 2
  const [x, y, radius] = [DIAL.middle, height / 2, 5.4]
  const mm = (value: number) => `calc(var(--mm) * ${String(value)})`
  return (
    <div className="series-episodes" style={{ height: mm(height) }}>
      <span className="series-episodes-name">{t('series.episodes')}</span>
      <div className="series-rings" role="group" aria-label={t('series.episodes.spoken', { season: say(row.title) })} style={{ left: mm(left), top: mm(top), width: mm(width), height: mm(height) }}>
        <svg viewBox={`0 0 ${String(width)} ${String(height)}`} aria-hidden>
          {hasDial ? (
            <>
              <circle className="series-ring" cx={x} cy={y} r={radius} />
              <path className="series-hand" d={`M ${String(x)} ${String(y)} L ${String(x + Math.cos(angle) * radius)} ${String(y + Math.sin(angle) * radius)}`} />
            </>
          ) : rings.map((ring, index) => {
            const radius = pitch * 0.36
            return (
              <Fragment key={index}>
                <circle className="series-ring" data-state={index < seen ? 'seen' : index === seen ? 'next' : undefined} cx={ring.x} cy={ring.y} r={radius} />
                {index < seen && <circle className="series-hole" cx={ring.x} cy={ring.y - radius * 0.1} r={radius * 0.88} />}
              </Fragment>
            )
          })}
        </svg>
        {hasDial && <span className="series-counter" style={{ left: mm(DIAL.middle + DIAL.radius + 3), lineHeight: mm(height) }}>{say(row.counter)}</span>}
        {model && (hasDial
          ? <Dial row={row} model={model} scale={unit} height={height} isInert={false} />
          : <Rings row={row} model={model} scale={unit} area={{ width, height }} isSingle={false} isInert={false} />)}
      </div>
    </div>
  )
}
