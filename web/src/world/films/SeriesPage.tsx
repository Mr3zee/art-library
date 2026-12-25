import type { OpenSeriesView, OpenSeriesViewModel } from 'art-library-client'
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react'
import { playSound } from '../../sound/player.ts'
import { say } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import type { CardModel, CardState } from '../papers/cardKind.ts'
import type { PageHandle } from '../usePages.ts'
import type { SeriesCard, SeriesStill } from './OpenCase.ts'
import { SeriesCardPage, type SeriesCardHandle } from './SeriesCardPage.tsx'
import { firstOut, printCans, printStrip } from './seriesPrint.ts'
import { planSeries, wholeWidth } from './seriesPlan.ts'
import { SeriesStrip } from './SeriesStrip.tsx'
import '../page.css'
import './film.css'
import './series.css'

interface SeriesPageProps {
  ref: Ref<PageHandle>
  engine: Engine | null
  view: OpenSeriesView
  card: CardState
  model: OpenSeriesViewModel
  /** The same view model with the names of the papers, see `modelOfItem`. */
  papers: CardModel
  hasScene: boolean
  screen: { width: number; height: number }
  pixelRatio: number
  isReading: boolean
  isClosing: boolean
  onClose: () => void
}

const NOT_STILL: SeriesStill = { strip: false, card: null, isTableFree: true }

/** The papers of an open travel case: the strip with the episodes, and one card, of a season or of the complete series. */
export function SeriesPage({ ref, engine, view, card, model, papers, hasScene, screen, pixelRatio, isReading, isClosing, onClose }: SeriesPageProps) {
  const { seasons } = view
  const [out, setOut] = useState(() => firstOut(seasons))
  const [wanted, setWanted] = useState<SeriesCard>(null)
  /** The card that is on the table, or on its way back. */
  const [shown, setShown] = useState<SeriesCard>(null)
  const [still, setStill] = useState(NOT_STILL)
  const cardPage = useRef<SeriesCardHandle>(null)
  const strip = useRef<HTMLDivElement>(null)
  const current = Math.min(out, seasons.length - 1)
  const season = seasons[current]
  const series = hasScene ? engine?.pulled.series : undefined
  const thickness = card.item.thicknessMm
  const shape = useMemo(() => ({ width: card.item.case ? wholeWidth(card.item.case.cans.length) : thickness, hasOther: false }), [card.item, thickness])
  const isCardWanted = wanted !== null && !isClosing
  const plan = planSeries(screen.width, screen.height, shape, isCardWanted || shown !== null)
  if (isCardWanted && shown === null) setShown(wanted)
  if (!isCardWanted && shown !== null && still.isTableFree && still.card === null) setShown(null)

  const print = useMemo(() => printStrip(view, current), [view, current])
  const cans = useMemo(() => printCans(seasons), [seasons])
  useLayoutEffect(() => {
    series?.show({ print, cans, out: current, card: isCardWanted ? wanted : null })
  }, [series, print, cans, current, wanted, isCardWanted])
  useLayoutEffect(() => {
    if (!series) return
    series.onStill = setStill
    return () => { series.onStill = () => undefined }
  }, [series])

  /** The view model has one open card. The can of its season is the one that is out. */
  const openCard = (kind: 'season' | 'series') => {
    if (kind === 'season') {
      if (!season) return
      model.openSeason(season.number)
    } else model.openSeries()
    playSound('open', { weight: 0.3 })
    setWanted(kind)
  }
  /** @returns `false` while a text on the card isn't valid */
  const closeCard = (): boolean => {
    if (cardPage.current?.leave() === false) return false
    setWanted(null)
    return true
  }
  const takeOut = (index: number) => {
    if (index === current) return
    if (wanted && !closeCard()) return
    playSound('paper')
    setOut(index)
  }
  useImperativeHandle(ref, () => ({
    dismiss: (isKey) => {
      if (wanted === null) return false
      if (!cardPage.current?.dismiss(isKey)) closeCard()
      return true
    },
    paint: () => { cardPage.current?.paint() },
  }))
  // The focus comes back to the thing that opened the card.
  const last = useRef(shown)
  useEffect(() => {
    const before = last.current
    last.current = shown
    if (before === null || shown !== null || isClosing) return
    strip.current?.querySelector<HTMLElement>(before === 'series' ? '.strip-head' : '.series-can')?.focus({ preventScroll: true })
  }, [shown, isClosing])
  const isReady = isReading || !hasScene
  const title = season ? say(season.title) : ''
  /** The card of the view model is the one on the table, except for a moment after a press. */
  const isCardOfView = shown !== null && (shown === 'series' ? card.season === null : card.season !== null)
  return (
    <>
      <SeriesStrip
        ref={strip}
        engine={hasScene ? engine : null}
        series={card.item}
        print={print}
        rows={seasons}
        plan={plan}
        current={current}
        isReady={isReady && !isClosing}
        isInert={isClosing || shown !== null}
        // The holes stay in reach beside a card, but the keyboard is in the card.
        isBesideCard={shown !== null && !isClosing && plan.isCardBeside}
        canTitle={title}
        model={model}
        onRow={takeOut}
        onOpenCan={() => { openCard('season') }}
        onHead={() => { if (wanted === 'series') closeCard(); else if (wanted === null) openCard('series') }}
        onFinish={(index) => {
          if (index !== current) setOut(index)
          const row = seasons[index]
          if (!row) return
          model.openSeason(row.number)
          setWanted('season')
        }}
        onClose={onClose}
      />
      {shown !== null && isCardOfView && (
        <SeriesCardPage
          key={shown === 'series' ? 'series' : card.season}
          ref={cardPage}
          engine={engine}
          view={view}
          row={shown === 'season' ? season ?? null : null}
          card={card}
          model={model}
          papers={papers}
          hasScene={hasScene}
          plan={plan}
          pixelRatio={pixelRatio}
          isReading={hasScene ? still.card === shown : true}
          isClosing={!isCardWanted}
          onClose={closeCard}
        />
      )}
    </>
  )
}
