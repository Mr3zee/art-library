import type { BookView, OpenSeriesViewModel, SeasonRowView } from 'art-library-client'
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { playSound } from '../../sound/player.ts'
import { say } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import type { PageHandle } from '../usePages.ts'
import type { SeriesCard, SeriesStill } from './OpenCase.ts'
import { firstOut, printCans, printStrip } from './seriesPrint.ts'
import { planSeries, shapeOf, type SeriesPlan } from './seriesPlan.ts'
import { SeriesStrip } from './SeriesStrip.tsx'
import '../page.css'
import './film.css'
import './series.css'

export interface SeriesCardHandle extends PageHandle {
  /** Folds the note and draws the last picture, before the card goes back. @returns `false` when the text of the note isn't valid */
  leave: () => boolean
}

/** What the card on the table gets. */
export interface TableCard {
  ref: Ref<SeriesCardHandle>
  /** The season of the card, or `null` for the card of the complete series. */
  row: SeasonRowView | null
  plan: SeriesPlan
  isReading: boolean
  isClosing: boolean
  /** The reader pulled the end of the strap, so the status card comes with the card of the series. */
  asksForStatus: boolean
  onClose: () => boolean
}

/** What the room gives to the papers of an item. */
export interface PaperProps {
  ref: Ref<PageHandle>
  engine: Engine | null
  hasScene: boolean
  screen: { width: number; height: number }
  pixelRatio: number
  isReading: boolean
  isClosing: boolean
  onClose: () => void
}

interface SeriesTableProps extends PaperProps {
  series: BookView
  seasons: readonly SeasonRowView[]
  /** `null` for a series that nobody can change. */
  model: OpenSeriesViewModel | null
  /** The season of the card in the view model. It is `undefined` when the card doesn't come from one. */
  season: number | null | undefined
  /** The card of a season, or of the complete series, must be ready. */
  onCard: (season: number | null) => void
  children: (card: TableCard) => ReactNode
}

const NOT_STILL: SeriesStill = { strip: false, card: null, isTableFree: true }

/** An open travel case: the strip with the episodes, the can of a season, and one card, of a season or of the complete series. */
export function SeriesTable({ ref, engine, series: item, seasons, model, season: seasonOfCard, onCard, hasScene, screen, isReading, isClosing, onClose, children }: SeriesTableProps) {
  const [out, setOut] = useState(() => firstOut(seasons))
  const [wanted, setWanted] = useState<SeriesCard>(null)
  /** The card that is on the table, or on its way back. */
  const [shown, setShown] = useState<SeriesCard>(null)
  const [asksForStatus, setAsksForStatus] = useState(false)
  const [still, setStill] = useState(NOT_STILL)
  const cardPage = useRef<SeriesCardHandle>(null)
  const strip = useRef<HTMLDivElement>(null)
  const current = Math.max(0, Math.min(out, seasons.length - 1))
  const season = seasons[current]
  const series = hasScene ? engine?.pulled.series : undefined
  const all = Math.max(1, seasons.length)
  const shape = useMemo(() => shapeOf(all, current), [all, current])
  /** The card on the table is the one that the reader wants. Another one goes back first. */
  const isCardWanted = wanted !== null && !isClosing && (shown === null || shown === wanted)
  const plan = planSeries(screen.width, screen.height, shape, isCardWanted || shown !== null)
  if (isCardWanted && shown === null) setShown(wanted)
  if (!isCardWanted && shown !== null && still.isTableFree && still.card === null) setShown(null)

  const print = useMemo(() => printStrip(item, seasons, current), [item, seasons, current])
  const cans = useMemo(() => printCans(seasons), [seasons])
  useLayoutEffect(() => {
    series?.show({ print, cans, out: current, card: isCardWanted ? wanted : null })
  }, [series, print, cans, current, wanted, isCardWanted])
  useLayoutEffect(() => series?.listen(setStill), [series])

  /** The view model has one open card. The can of its season is the one that is out. */
  const openCard = (kind: 'season' | 'series') => {
    if (kind === 'season') {
      if (!season) return
      onCard(season.number)
    } else onCard(null)
    playSound('open', { weight: 0.3 })
    setAsksForStatus(false)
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
  const isReady = (isReading && still.strip) || !hasScene
  const title = season ? say(season.title) : ''
  /** The card of the view model is the one on the table, except for a moment after a press. */
  const isCardOfView = shown !== null && (seasonOfCard === undefined || (shown === 'series' ? seasonOfCard === null : seasonOfCard === season?.number))
  return (
    <>
      <SeriesStrip
        ref={strip}
        engine={hasScene ? engine : null}
        series={item}
        print={print}
        rows={seasons}
        plan={plan}
        current={current}
        isReady={isReady && !isClosing}
        isInert={isClosing || shown !== null}
        isClosing={isClosing}
        // The holes stay in reach beside a card, but the keyboard is in the card.
        isBesideCard={shown !== null && !isClosing && plan.isCardBeside}
        canTitle={title}
        model={model}
        onRow={takeOut}
        // The can without a season has no card of its own.
        onOpenCan={() => { openCard(season ? 'season' : 'series') }}
        onHead={() => {
          if (wanted === null || closeCard()) { if (wanted !== 'series') openCard('series') }
        }}
        onStrap={() => {
          engine?.pulled.pullRibbon()
          openCard('series')
          setAsksForStatus(true)
        }}
        onFinish={(index) => {
          if (index !== current) setOut(index)
          const row = seasons[index]
          if (!row) return
          onCard(row.number)
          setAsksForStatus(false)
          setWanted('season')
        }}
        // One press puts the item back, also with a card or its note on the table.
        onClose={() => {
          cardPage.current?.leave()
          onClose()
        }}
      />
      {shown !== null && isCardOfView && (
        <CardSlot
          ref={cardPage}
          row={shown === 'season' ? season ?? null : null}
          plan={plan}
          isReading={hasScene ? still.card === shown : true}
          isClosing={!isCardWanted}
          asksForStatus={asksForStatus}
          onClose={closeCard}
        >
          {children}
        </CardSlot>
      )}
    </>
  )
}

/** The card is of the caller, and its place on the table is of this file. */
function CardSlot({ children, ...card }: TableCard & Pick<SeriesTableProps, 'children'>) {
  return children(card)
}
