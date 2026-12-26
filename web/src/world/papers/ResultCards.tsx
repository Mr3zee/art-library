import { useState } from 'react'
import { playSound } from '../../sound/player.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import type { CatalogModel, CatalogState } from './catalogKind.ts'
import { CardSheet, PILE_STEP } from './CardSheet3D.ts'
import { CARD_Z, type CardPlace } from './catalogRect.ts'
import { BEHIND_MM, standIn, UNIT } from './standIn.ts'
import { PaperLayer, type PaperParts } from './PaperLayer.tsx'
import { PER_PAGE, STRIP, type Cards, type ResultPage } from './resultPages.ts'
import { useKept } from './useKept.ts'

/** The part of the found cards behind the first card, in CSS pixels. */
const HIDDEN = 60
const NO_CARDS: Cards = []

interface ResultCardsProps {
  engine: Engine | null
  isOpen: boolean
  /** The name of the list for a screen reader. */
  label: string
  catalog: Pick<CatalogState, 'cards' | 'isBusy'>
  model: Pick<CatalogModel, 'choose'>
  place: CardPlace
  drawer: number
  page: ResultPage
}

/** The found cards. They stand behind the first card, and each one is a little higher than the one in front of it. */
export function ResultCards({ engine, isOpen, label, catalog, model, place, drawer, page }: ResultCardsProps) {
  const cards = useKept(isOpen ? catalog.cards : null) ?? NO_CARDS
  const count = Math.min(PER_PAGE, cards.length)
  const { rect: card, tilt } = place
  const width = card.width - 6
  const shape = [count, width, tilt].join()
  const [parts, setParts] = useState(() => ({ shape, count, build: builder(count, width, tilt) }))
  if (isOpen && parts.shape !== shape) setParts({ shape, count, build: builder(count, width, tilt) })
  const rise = parts.count * STRIP
  const rect = { left: card.left + 3, top: card.top - rise, width, height: rise + HIDDEN }
  // The lower edges of the cards are behind the first one, so only their middle moves.
  const { home, stands } = standIn(engine, drawer, { ...place, rect }, { behind: BEHIND_MM.found })
  return (
    <PaperLayer engine={engine} className="catalog-results" isOpen={isOpen} rect={rect} unit={UNIT} z={CARD_Z - 1.2} home={home} stands={stands} build={parts.build}>
      <ol aria-label={label} key={page.first}>
        {cards.slice(page.first, page.first + PER_PAGE).map((each, index) => (
          <li key={page.first + index} style={{ height: STRIP }}>
            <button
              type="button"
              disabled={catalog.isBusy}
              onClick={() => {
                playSound('paper')
                model.choose(page.first + index)
              }}
            >
              <b dir="auto">{each.title}</b>
              <span dir="auto">{each.facts}</span>
            </button>
          </li>
        ))}
      </ol>
    </PaperLayer>
  )
}

/** The first card is behind the other ones. */
const builder = (count: number, width: number, tilt: number) => (materials: Materials): PaperParts => {
  const height = count * STRIP + HIDDEN
  const sheets = Array.from({ length: count }, (_, index) => {
    const own = height - index * STRIP
    const { parts } = new CardSheet(materials, { width: width / UNIT, height: own / UNIT, tilt, isPlain: true })
    for (const part of parts.parts) {
      part.position.x += (((index * 37) % 5) - 2) * 0.4
      part.position.y += (own - height) / 2 / UNIT
      part.position.z += (index - count) * PILE_STEP
    }
    return parts
  })
  return {
    parts: sheets.flatMap(({ parts }) => [...parts]),
    tilt,
    dispose: () => {
      for (const sheet of sheets) sheet.dispose()
    },
  }
}
