import type { CSSProperties } from 'react'
import colors from '../../design/films.colors.json' with { type: 'json' }
import { RULE_SHARE } from '../books/inkPainter.ts'
import type { Sheet } from '../books/spread.ts'
import type { Rect } from '../papers/rect.ts'
import { CARD } from './canPlan.ts'
import type { CardSize } from './HandCan.ts'
import { SERIES_CARD } from './seriesPlan.ts'

const mm = (value: number) => `calc(var(--mm) * ${value.toFixed(3)})`

/** The place of a sheet in the layer, which begins one width of the card left of it. */
const placeOn = (card: CardSize) => ({ left, top, width, height }: Sheet): CSSProperties => ({ left: mm(left + card.width), top: mm(top), width: mm(width), height: mm(height) })

/** The style of the layer over the papers of an open can. */
const layerOf = (size: CardSize) => ({ card, unit }: { card: Rect; unit: number }): CSSProperties =>
  ({ left: card.left - size.width * unit, top: card.top, width: mm(size.width * 2), height: mm(size.height), '--mm': `${String(unit)}px`, '--rule-share': RULE_SHARE }) as CSSProperties

export const at = placeOn(CARD)
export const filmLayer = layerOf(CARD)
/** The wide card of a season and of a series. */
export const atSeries = placeOn(SERIES_CARD)
/** The next ring on a card has the color of the one on the strip. */
export const seriesLayer = (plan: Parameters<ReturnType<typeof layerOf>>[0]): CSSProperties => ({ ...layerOf(SERIES_CARD)(plan), '--next-ring': colors.strip.next }) as CSSProperties
