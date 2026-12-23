import type { CardCatalogViewModel } from 'art-library-client'
import { useCallback } from 'react'
import { playSound } from '../../sound/player.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import type { CardKind, Catalog } from '../useCatalog.ts'
import { CardSheet } from './CardSheet3D.ts'
import { CARD_Z, type CardPlace } from './catalogRect.ts'
import { standIn, UNIT } from './standIn.ts'
import { PaperLayer } from './PaperLayer.tsx'

/** The tabs are this much higher than the card in front of them, in CSS pixels. */
export const TAB_PX = 25
const SIDE = 12
const KINDS: readonly CardKind[] = ['find', 'hand', 'list']

interface GuideCardsProps {
  engine: Engine | null
  catalog: Catalog
  model: CardCatalogViewModel
  isOpen: boolean
  place: CardPlace
  /** The first card has a book on it, so its tab brings an empty one. */
  hasBook: boolean
  /** The height of the other cards between the guide and the first card, in CSS pixels. */
  rise: number
}

/** The guide behind the index card. Its tabs bring another card: for one book, for a card by hand, or for a list. */
export function GuideCards({ engine, catalog, model, isOpen, place, hasBook, rise }: GuideCardsProps) {
  const { rect, tilt } = place
  const { width, height } = rect
  const wide = (width - 2 * SIDE) / KINDS.length
  const build = useCallback(
    (materials: Materials) => {
      const tabs = KINDS.map((_, index) => [(-width / 2 + SIDE + index * wide + 3) / UNIT, (wide - 6) / UNIT] as const)
      return new CardSheet(materials, { width: (width - 4) / UNIT, height: height / UNIT, tabs, tabHeight: TAB_PX / UNIT, tilt }).parts
    },
    [width, height, wide, tilt],
  )
  const names: Record<CardKind, string> = { find: hasBook ? 'Another book' : 'One book', hand: 'By hand', list: 'A list' }
  return (
    <PaperLayer
      engine={engine}
      className="catalog-guide"
      isOpen={isOpen}
      rect={{ ...rect, top: rect.top - rise }}
      unit={UNIT}
      z={CARD_Z - 7}
      {...standIn(engine, catalog.drawer, place)}
      build={build}
    >
      <div role="group" aria-label="Kinds of cards" className="catalog-tabs" style={{ top: -TAB_PX, height: TAB_PX, insetInline: SIDE }}>
        {KINDS.map((kind) => {
          const isHere = catalog.kind === kind && !(kind === 'find' && hasBook)
          return (
            <button
              key={kind}
              type="button"
              aria-current={isHere}
              onClick={() => {
                if (isHere) return
                playSound('paper')
                if (kind === 'find' && hasBook) {
                  model.putAway()
                  model.type('')
                }
                catalog.turnTo(kind)
              }}
            >
              {names[kind]}
            </button>
          )
        })}
      </div>
    </PaperLayer>
  )
}
