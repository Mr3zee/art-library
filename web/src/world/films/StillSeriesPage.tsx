import type { BookView, CratedSeasonView, CrossedOutLineView } from 'art-library-client'
import { useImperativeHandle, useMemo, useRef } from 'react'
import { say, t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import { CardWordsContext, crossedLine, SERIES_WORDS, withLinesOf } from '../papers/cardKind.ts'
import { PrivateNote } from '../papers/PrivateNote.tsx'
import { StillLines } from '../papers/StillLines.tsx'
import type { PageHandle } from '../usePages.ts'
import { CopyStamps } from './FilmHead.tsx'
import { atSeries, seriesLayer } from './filmLayer.ts'
import { SERIES_NOTE } from './filmSheets.ts'
import { filmStatus } from './filmText.ts'
import { Episodes, SeriesCardHead } from './SeriesCardPage.tsx'
import { SERIES_CARD } from './seriesPlan.ts'
import { SeriesTable, type PaperProps, type TableCard } from './SeriesTable.tsx'
import { useStillPages } from './useStillPages.ts'

interface StillSeriesPageProps extends PaperProps {
  series: BookView
  seasons: readonly CratedSeasonView[]
  privateNotes: string | null
  crossedOutNotes: readonly CrossedOutLineView[]
}

/** The papers of a series that lies in the crate (P-124). They get no view model, so no later change can bring a control in here. */
export function StillSeriesPage({ series, seasons, privateNotes, crossedOutNotes, ...room }: StillSeriesPageProps) {
  const { engine, hasScene, pixelRatio } = room
  const rows = useMemo(() => seasons.map(({ row }) => row), [seasons])
  return (
    <SeriesTable {...room} series={series} seasons={rows} model={null} season={undefined} onCard={() => undefined}>
      {(table) => {
        const own = table.row && seasons.find(({ row }) => row === table.row)?.card
        const notes = own ? { privateNotes: own.privateNotes ?? null, crossedOutNotes: own.crossedOutNotes.map(crossedLine) } : { privateNotes, crossedOutNotes }
        return <StillSeriesCard key={table.row?.number ?? 'series'} {...table} {...notes} engine={engine} series={series} item={own ? withLinesOf(series, own) : series} hasScene={hasScene} pixelRatio={pixelRatio} />
      }}
    </SeriesTable>
  )
}

interface StillSeriesCardProps extends TableCard {
  engine: Engine | null
  series: BookView
  /** The series with the lines of this card. */
  item: BookView
  privateNotes: string | null
  crossedOutNotes: readonly CrossedOutLineView[]
  hasScene: boolean
  pixelRatio: number
}

function StillSeriesCard({ ref, engine, series, item, row, privateNotes, crossedOutNotes, hasScene, plan, pixelRatio, isReading, isClosing, onClose }: StillSeriesCardProps) {
  const handle = useRef<PageHandle>(null)
  const { card: place, unit } = plan
  const {
    refs: { root, ink, card, list, note }, isNight, lines, folded, setFolded, openLine, isNoteOut, setIsNoteOut, noteState, setNoteState, long, toggle, isCovered,
  } = useStillPages({ ref: handle, engine, item, hasScene, place: `${String(place.left)} ${String(place.top)} ${String(unit)}`, pixelRatio })
  useImperativeHandle(ref, () => ({
    dismiss: (isKey) => handle.current?.dismiss(isKey) ?? false,
    paint: () => handle.current?.paint(),
    leave: () => {
      setIsNoteOut(false)
      handle.current?.paint()
      return true
    },
  }))
  const isUnderNote = noteState !== 'in'
  const status = filmStatus(series)
  const title = row ? say(row.title) : series.title
  return (
    <CardWordsContext value={SERIES_WORDS}>
      <div ref={root} className="page film-page series-card-page" role="dialog" aria-label={row ? t('series.card.season.spoken', { season: title, title: series.title }) : t('series.card.spoken', { title })} data-scale data-ready={isReading || !hasScene} data-night={isNight} data-plain={!hasScene} style={seriesLayer(plan)}>
        <div className="page-text">
          <div ref={ink} className="page-ink" inert={isClosing}>
            <div
              ref={card}
              className="page-card film-card series-card"
              tabIndex={0}
              role="group"
              aria-label={title}
              inert={isUnderNote}
              style={{ ...atSeries({ left: 0, top: 0, ...SERIES_CARD }), visibility: isUnderNote && hasScene && noteState === 'out' ? 'hidden' : undefined }}
            >
              <SeriesCardHead series={series} row={row} />
              {row ? <Episodes row={row} model={null} unit={unit} /> : (
                <div className="series-facts">
                  {status && <span className="series-status">{status}</span>}
                  {series.media.length > 0 && <CopyStamps media={series.media} onStamp={null} />}
                </div>
              )}
              <StillLines lines={lines} list={list} openLine={openLine} onToggle={toggle} folded={folded} onUnfold={() => { setFolded(new Set()) }} long={long} hasShortRating />
            </div>
          </div>
        </div>
        <PrivateNote
          ref={note}
          engine={hasScene ? engine : null}
          view={{ notesDraft: isNoteOut && !isClosing ? { text: privateNotes ?? '', isSaving: false, problem: null, remaining: null } : null, privateNotes, crossedOutNotes }}
          model={null}
          onOpen={() => { setIsNoteOut(true) }}
          onFold={() => { setIsNoteOut(false) }}
          sheets={SERIES_NOTE}
          corner={SERIES_NOTE.folded.height}
          at={atSeries}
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
        <button type="button" className="page-back" inert={isClosing} onClick={() => { onClose() }}>{t('series.card.away')}</button>
      </div>
    </CardWordsContext>
  )
}
