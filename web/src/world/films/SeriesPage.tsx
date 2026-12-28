import type { OpenSeriesView, OpenSeriesViewModel } from 'art-library-client'
import type { CardModel, CardState } from '../papers/cardKind.ts'
import { WithLightTable } from './WithLightTable.tsx'
import { SeriesCardPage } from './SeriesCardPage.tsx'
import { SeriesTable, type PaperProps } from './SeriesTable.tsx'

interface SeriesPageProps extends PaperProps {
  view: OpenSeriesView
  card: CardState
  model: OpenSeriesViewModel
  /** The same view model with the names of the papers, see `modelOfItem`. */
  papers: CardModel
  onCorrect: (itemId: string) => void
}

/** The papers of the open series. */
export function SeriesPage({ view, card, model, papers, onCorrect, ...room }: SeriesPageProps) {
  const { engine, hasScene, pixelRatio } = room
  return (
    <SeriesTable
      {...room}
      series={card.series}
      seasons={view.seasons}
      model={model}
      season={card.season}
      onCard={(season) => {
        if (season === null) model.openSeries()
        else model.openSeason(season)
      }}
    >
      {(table) => (
        <WithLightTable key={card.season ?? 'series'} ref={table.ref} item={card.series} hasScene={hasScene}>
          {(tableWord) => (
            <SeriesCardPage {...table} engine={engine} view={view} card={card} model={model} papers={papers} hasScene={hasScene} pixelRatio={pixelRatio} onCorrect={onCorrect} tableWord={tableWord} />
          )}
        </WithLightTable>
      )}
    </SeriesTable>
  )
}
