import { createOpenBookViewModel, createOpenFilmViewModel, createOpenSeriesViewModel } from 'art-library-client'
import { useEffect, useMemo, useState } from 'react'
import { shelfGatewayOf } from '../gateway.ts'
import { formats, say, t, writeDate } from '../texts/texts.ts'
import { useViewModel } from '../useViewModel.ts'
import type { ItemKind } from './books/itemKind.ts'
import type { Engine } from './Engine.ts'
import { filmScript } from './films/filmScript.ts'
import { useLateScript } from './lateScript.ts'
import { cardOfBook, cardOfItem, modelOfItem } from './papers/cardKind.ts'

const createBook = (wing: string) => createOpenBookViewModel(shelfGatewayOf(wing), formats().dateOrder, writeDate)
const createFilm = (wing: string) => createOpenFilmViewModel(shelfGatewayOf(wing), formats().dateOrder, writeDate)
const createSeries = (wing: string) => createOpenSeriesViewModel(shelfGatewayOf(wing), formats().dateOrder, writeDate)

/** The item in front of the reader: a book, a film, or a series. It stays on the screen until it is back on its board. */
export function useOpenItem(engine: Engine | null, wing: string, opensAs: ItemKind['opensAs']) {
  // The model of the other kind has no open item, so it costs nothing.
  const [bookView, bookModel] = useViewModel(createBook, wing)
  const [filmView, filmModel] = useViewModel(createFilm, wing)
  const [seriesView, seriesModel] = useViewModel(createSeries, wing)
  const isFilm = opensAs === 'film'
  /** The kind of the last item that the reader took in the film room. */
  const [isSeries, setIsSeries] = useState(false)
  const itemView = isSeries ? seriesView : filmView
  const card = useMemo(() => (isFilm ? cardOfItem(itemView) : cardOfBook(bookView)), [isFilm, itemView, bookView])
  const filmPapers = useMemo(() => modelOfItem(filmModel), [filmModel])
  const seriesPapers = useMemo(() => modelOfItem(seriesModel), [seriesModel])
  const opened = useMemo(() => card && { card, filmView, seriesView, isSeries }, [card, filmView, seriesView, isSeries])
  // The card of a season has other lines, and the case in the room stays the same.
  const item = (isFilm ? itemView.item?.book : card?.item) ?? null
  /** The last state of the open item, with its unfinished line. */
  const [pulled, setPulled] = useState<typeof opened>(null)
  const [isReading, setIsReading] = useState(false)
  if (opened && opened !== pulled) setPulled(opened)
  useEffect(() => {
    if (!engine) return
    if (item) engine.open(item)
    else {
      engine.close()
      engine.stamp.withdraw()
      engine.wordStamp.withdraw()
    }
  }, [engine, item])
  const model = isSeries ? seriesModel : isFilm ? filmModel : bookModel
  const { phase } = useLateScript(filmScript)
  /** The film whose can went back because its papers didn't load. */
  const [lostId, setLostId] = useState<string | null>(null)
  const open = (itemId: string, isOfSeries = isSeries) => {
    setLostId(null)
    if (isFilm) filmScript.load()
    setIsSeries(isOfSeries)
    ;(isOfSeries ? seriesModel : isFilm ? filmModel : bookModel).pullOut(itemId)
  }
  const isLost = isFilm && item !== null && phase === 'failed'
  if (isLost && lostId !== item.itemId) setLostId(item.itemId)
  useEffect(() => {
    if (isLost) model.putBack()
  }, [isLost, model])
  const { whyClosed, canTryAgain } = isFilm ? itemView : bookView
  const problem = isFilm ? itemView.problem && say(itemView.problem.message) : bookView.problem?.text
  // The item is gone, so nothing can work again.
  const text = whyClosed ? say(whyClosed) : problem
  return {
    /** The open item, or `null` when it goes back or none is open. */
    card,
    /** What the slip says about the film or the book until the reader answers it. */
    problem: lostId !== null && isFilm
      ? { text: t('film.papers.lost', { thing: isSeries ? 'case' : 'other' }), canTryAgain: true, tryAgain: () => { open(lostId) }, leave: () => { setLostId(null) } }
      : text ? {
        text,
        canTryAgain: !whyClosed && canTryAgain,
        tryAgain: () => { model.tryAgain() },
        leave: () => { model.dismissProblem() },
      } : null,
    bookModel,
    filmModel,
    filmPapers,
    seriesModel,
    seriesPapers,
    // Without the 3D scene, an item has no way to go back.
    shown: opened ?? (engine ? pulled : null),
    /** The item goes back to its board. */
    isClosing: !item,
    isSeries,
    isReading,
    setIsReading,
    open,
    close: () => { model.putBack() },
    forget: () => { setPulled(null) },
  }
}
