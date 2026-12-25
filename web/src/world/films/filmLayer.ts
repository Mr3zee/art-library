import type { CSSProperties } from 'react'
import { RULE_SHARE } from '../books/inkPainter.ts'
import type { Sheet } from '../books/spread.ts'
import { CARD, type CanPlan } from './canPlan.ts'

const mm = (value: number) => `calc(var(--mm) * ${value.toFixed(3)})`
/** The place of a sheet in the layer, which begins one width of the card left of it. */
export const at = ({ left, top, width, height }: Sheet): CSSProperties => ({ left: mm(left + CARD.width), top: mm(top), width: mm(width), height: mm(height) })

/** The style of the layer over the papers of an open can. */
export function filmLayer(plan: CanPlan): CSSProperties {
  const { card, unit } = plan
  return { left: card.left - CARD.width * unit, top: card.top, width: mm(CARD.width * 2), height: mm(CARD.height), '--mm': `${String(unit)}px`, '--rule-share': RULE_SHARE } as CSSProperties
}
