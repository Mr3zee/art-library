import { useCallback } from 'react'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import type { Materials } from '../materials/materials.ts'
import { CardSheet } from './CardSheet3D.ts'
import { CARD_Z, type CardPlace } from './catalogRect.ts'
import { standIn, UNIT } from './standIn.ts'
import { PaperLayer } from './PaperLayer.tsx'

/** The tabs are this much higher than the card in front of them, in CSS pixels. */
export const TAB_PX = 25
const SIDE = 12
/** The found cards stand between the guide and the first card, also in the drawer. */
const BEHIND_MM = 4

/** One tab of the guide. It brings another card. */
export interface GuideTab {
  name: string
  /** Its card is in front now. */
  isHere: boolean
  /** The card in front can't change to this one. */
  isOff?: boolean
  onTurn: () => void
}

interface GuideCardsProps {
  engine: Engine | null
  drawer: number
  isOpen: boolean
  place: CardPlace
  /** Their number stays the same as long as the drawer is open. */
  tabs: readonly GuideTab[]
  /** The height of the other cards between the guide and the first card, in CSS pixels. */
  rise: number
}

/** The guide behind the index card, with its tabs. */
export function GuideCards({ engine, drawer, isOpen, place, tabs, rise }: GuideCardsProps) {
  const { rect, tilt } = place
  const { width, height } = rect
  const count = tabs.length
  const wide = (width - 2 * SIDE) / count
  const build = useCallback(
    (materials: Materials) => {
      const places = Array.from({ length: count }, (_, index) => [(-width / 2 + SIDE + index * wide + 3) / UNIT, (wide - 6) / UNIT] as const)
      return new CardSheet(materials, { width: (width - 4) / UNIT, height: height / UNIT, tabs: places, tabHeight: TAB_PX / UNIT, tilt }).parts
    },
    [width, height, wide, count, tilt],
  )
  return (
    <PaperLayer
      engine={engine}
      className="catalog-guide"
      isOpen={isOpen}
      rect={{ ...rect, top: rect.top - rise }}
      unit={UNIT}
      // It stands in front of the knobs of the doors, and behind the found cards.
      z={CARD_Z - 6}
      {...standIn(engine, drawer, place, { behind: BEHIND_MM, above: TAB_PX })}
      build={build}
    >
      <div role="group" aria-label={t('catalog.tabs.spoken')} className="catalog-tabs" style={{ top: -TAB_PX, height: TAB_PX, insetInline: SIDE }}>
        {tabs.map(({ name, isHere, isOff = false, onTurn }, index) => (
          <button
            key={index}
            type="button"
            aria-current={isHere}
            {...(isOff ? { 'aria-disabled': true } : {})}
            onClick={() => {
              if (isHere || isOff) return
              playSound('paper')
              onTurn()
            }}
          >
            {name}
          </button>
        ))}
      </div>
    </PaperLayer>
  )
}
