import type { CardCatalogView, CardCatalogViewModel } from 'art-library-client'
import { useState } from 'react'
import type { Object3D } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { PaperLayer, type PaperParts } from './PaperLayer.tsx'
import type { ScreenPose } from './Papers.ts'
import type { Rect } from './rect.ts'
import { createPaperSheet } from './Sheet3D.ts'
import { useKept } from './useKept.ts'

const UNIT = tokens['size.slip-grain']
const STRIP = tokens['size.near-strip']
const PER_PAGE = 4
/** The place on the index card, below its line. */
const TOP = 104
const SIDE = 10
const Z = 153
const NO_CARDS: CardCatalogView['cards'] = []

interface ResultCardsProps {
  engine: Engine | null
  isOpen: boolean
  view: CardCatalogView
  model: CardCatalogViewModel
  card: Rect
  home: (engine: Engine) => ScreenPose
}

/** The cards of the found books. Each one covers the lower part of the one behind it, so the reader sees their upper lines. */
export function ResultCards({ engine, isOpen, view, model, card, home }: ResultCardsProps) {
  const cards = useKept(isOpen ? view.cards : null) ?? NO_CARDS
  const [page, setPage] = useState({ cards, first: 0 })
  // A new search starts with its first card. The place of an owned book can change without a search.
  if (page.cards !== cards) setPage({ cards, first: isSameSearch(page.cards, cards) ? page.first : 0 })
  const count = Math.min(PER_PAGE, cards.length)
  const width = card.width - 2 * SIDE
  const [parts, setParts] = useState(() => ({ count, width, build: builder(count, width) }))
  if (isOpen && (parts.count !== count || parts.width !== width)) setParts({ count, width, build: builder(count, width) })
  const rect = { left: card.left + SIDE, top: card.top + TOP, width, height: parts.count * STRIP + (cards.length > PER_PAGE ? 26 : 8) }
  const pages = Math.ceil(cards.length / PER_PAGE)
  return (
    <PaperLayer engine={engine} className="catalog-results" isOpen={isOpen} rect={{ ...rect, height: parts.count * STRIP + 8 }} unit={UNIT} z={Z} home={home} build={parts.build}>
      <ol aria-label="Found books" key={page.first}>
        {cards.slice(page.first, page.first + PER_PAGE).map((each, index) => (
          <li key={page.first + index} style={{ height: STRIP }}>
            <button
              type="button"
              disabled={view.isBusy}
              onClick={() => {
                playSound('paper')
                model.choose(page.first + index)
              }}
            >
              <b dir="auto">{each.title}</b>
              <span dir="auto">{[each.authors.join(', '), each.publishYear, each.owned?.text].filter((part) => !!part).join(' · ')}</span>
            </button>
          </li>
        ))}
      </ol>
      {pages > 1 && (
        <button
          type="button"
          className="paper-word catalog-more"
          data-quiet
          onClick={() => {
            playSound('paper')
            setPage({ cards, first: page.first + PER_PAGE < cards.length ? page.first + PER_PAGE : 0 })
          }}
        >
          {page.first + PER_PAGE < cards.length ? `More cards (${String(page.first / PER_PAGE + 1)} of ${String(pages)})` : 'Back to the first cards'}
        </button>
      )}
    </PaperLayer>
  )
}

type Cards = CardCatalogView['cards']

const isSameSearch = (before: Cards, now: Cards) => before.length === now.length && before.every((card, index) => card.title === now[index]?.title && card.isbn13 === now[index].isbn13)

/** The first card is behind the other ones. */
const builder = (count: number, width: number) => (materials: Materials): PaperParts => {
  const height = count * STRIP + 8
  const sheets = Array.from({ length: count }, (_, index) => {
    const own = height - index * STRIP
    const sheet = createPaperSheet(materials, width / UNIT, own / UNIT, materials.indexCard)
    for (const part of sheet.parts) {
      part.position.x = (((index * 37) % 5) - 2) * 0.3
      part.position.y = (own - height) / 2 / UNIT
      part.position.z = index * 1.1
    }
    return sheet
  })
  return {
    parts: sheets.flatMap(({ parts }): Object3D[] => parts),
    dispose: () => {
      for (const sheet of sheets) sheet.dispose()
    },
  }
}
