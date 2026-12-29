import { IN_CASE } from '../../../friends/caseSpace.ts'
import type { Rect } from '../../../papers/rect.ts'

/** The pages of the leaflet in the cartridge "You". */
export const LEAFLET_PAGES = ['sharing', 'hidden', 'blocked'] as const
export type LeafletPage = (typeof LEAFLET_PAGES)[number]

/** The largest size of the leaflet. */
const LEAFLET = { width: 440, height: 580 }
/** Its lines are too short in less space beside the cartridge. */
const LEAST_WIDTH = 340
const MARGIN = 12
/** The edge of the leaflet that stays in the cartridge. */
export const INSIDE = 8
/** The least part of the cartridge in the window: it has the name. */
const LEAST = 76

/**
 * Where the leaflet and its cartridge are on the window, so none of them hides the words of the other. The leaflet comes straight out of the cartridge,
 * so it is smaller than the space in it: beside the cartridge in both directions, and above the cartridge in its width.
 */
export function planLeaflet(screen: { width: number; height: number }, inHand: Rect): { leaflet: Rect; cartridge: Rect } {
  const inside = { width: Math.floor(inHand.width * IN_CASE), height: Math.floor(inHand.height * IN_CASE) }
  const beside = Math.min(LEAFLET.width, inside.width, screen.width - 2 * MARGIN - inHand.width + INSIDE)
  if (beside >= LEAST_WIDTH) {
    const height = Math.min(inside.height, screen.height - 2 * MARGIN)
    const left = Math.min(inHand.left, screen.width - MARGIN - inHand.width - beside + INSIDE)
    return { cartridge: { ...inHand, left }, leaflet: { left: left + inHand.width - INSIDE, top: inHand.top + (inHand.height - height) / 2, width: beside, height } }
  }
  // No space beside it: the leaflet comes out at the top.
  const width = Math.min(LEAFLET.width, inside.width, screen.width - 2 * MARGIN)
  const height = Math.min(LEAFLET.height, screen.height - MARGIN - LEAST + INSIDE)
  const top = Math.max(inHand.top, MARGIN + height - INSIDE)
  return { cartridge: { ...inHand, top }, leaflet: { left: inHand.left + (inHand.width - width) / 2, top: top + INSIDE - height, width, height } }
}
