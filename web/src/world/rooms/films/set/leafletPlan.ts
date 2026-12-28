import type { Rect } from '../../../papers/rect.ts'

/** The pages of the leaflet in the cartridge "You". */
export const LEAFLET_PAGES = ['sharing', 'hidden', 'blocked'] as const
export type LeafletPage = (typeof LEAFLET_PAGES)[number]

const LEAFLET = { width: 380, height: 580 }
const MARGIN = 12
/** The edge of the leaflet that stays in the cartridge. */
const INSIDE = 8
/** The least part of the cartridge in the window: it has the name. */
const LEAST = 76

/** Where the leaflet and its cartridge are on the window, so none of them hides the words of the other. */
export function planLeaflet(screen: { width: number; height: number }, inHand: Rect): { leaflet: Rect; cartridge: Rect } {
  const width = Math.min(LEAFLET.width, screen.width - 2 * MARGIN)
  const together = inHand.width + width - INSIDE
  if (together + 2 * MARGIN <= screen.width) {
    const height = Math.min(LEAFLET.height, screen.height - 2 * MARGIN)
    const left = Math.min(inHand.left, screen.width - MARGIN - together)
    return { cartridge: { ...inHand, left }, leaflet: { left: left + inHand.width - INSIDE, top: (screen.height - height) / 2, width, height } }
  }
  // No space beside it: the leaflet comes out at the top.
  const height = Math.min(LEAFLET.height, screen.height - MARGIN - LEAST + INSIDE)
  const top = Math.max(inHand.top, MARGIN + height - INSIDE)
  return { cartridge: { ...inHand, top }, leaflet: { left: (screen.width - width) / 2, top: top + INSIDE - height, width, height } }
}
