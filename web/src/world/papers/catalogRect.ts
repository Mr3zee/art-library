import { tokens } from '../../design/design.ts'
import { nearestStop, type Framing } from '../framing.ts'
import type { Room } from '../room.ts'
import type { CardKind } from '../useCatalog.ts'
import type { Rect } from './rect.ts'
import { placeOnWindow } from './slipRect.ts'

/** The index card is right in front of the doors, and the books from the drawer pass in front of it. The guide behind it stands clear of the knobs, which end at 23.1 mm. */
export const CARD_Z = 34
/** The cards change their places in the drawer without touching each other. */
export const DEPTH: Record<CardKind, number> = { find: CARD_Z, hand: CARD_Z + 1.4, list: CARD_Z + 2.8 }
/** While books come out, the edge of the card stands on the drawer. */
const OVERLAP = 14
const GAP = 2
/** The guide is so far behind the card. */
export const GUIDE_BEHIND = 10
/** The air between a card and the counter of the lift below it, in millimeters. */
const OVER_COUNTER = 2
/** The air between a card and the wheel at the right of the bookcase, in millimeters. */
const BESIDE_WHEEL = 3

export interface CardPlace {
  rect: Rect
  /** The middle of the drawer on the window, when the camera is at the stop of the drawer. */
  drawerX: number
  /** The upper edge of the drawer on the window, when the camera looks at the library. */
  drawerY: number
  /** The angle of the card in radians. No two drawers beside each other have the same one. */
  tilt: number
}

/**
 * The index card stands on its open drawer, or above the counter of the lift when it reaches over it. In a narrow window, the camera is at the part of the bookcase with the drawer.
 *
 * @param isList the card of a list moves aside for its books, and it can pass over the counter then
 * @param target the place in the room that gets books from the drawer now, or `null`. The card then makes way for them.
 */
export function placeCard(framing: Framing, room: Room, drawer: number, isList: boolean, target: number | null): CardPlace {
  const margin = tokens['size.near-margin']
  const width = Math.min(tokens['size.near-card'], framing.width - 2 * margin)
  const height = tokens['size.near-card-height']
  const place = room.drawers[drawer] ?? { x: 0, y: 0, width: 0, height: 0 }
  const middle = place.x + place.width / 2
  const stop = nearestStop(framing, middle)
  const front = placeOnWindow(framing, { left: place.x, right: place.x + place.width, bottom: place.y, top: place.y + place.height }, CARD_Z, stop)
  const tilt = (drawer % 2 === 0 ? 1 : -1) * (0.018 + ((drawer * 37) % 5) * 0.002)
  const drawerX = front.left + front.width / 2
  // The wheel stands in front of the depth of the card, so the card and its thread end beside it.
  const wheel = placeOnWindow(framing, { left: room.cart.left - BESIDE_WHEEL, right: room.cart.right, bottom: 0, top: 0 }, CARD_Z, stop).left
  const last = Math.max(margin, Math.min(framing.width - margin, wheel - Math.abs(Math.sin(tilt)) * (height / 2)) - width)
  const [left, right] = [front.left + OVERLAP - width, Math.min(last, front.left + front.width - OVERLAP)]
  const centered = Math.max(margin, Math.min(last, drawerX - width / 2))
  const beside = target === null ? [] : target > middle ? [left, right] : [right, left]
  const x = beside.find((each) => each >= margin && each <= last) ?? centered
  // The lower corner doesn't touch the drawer.
  const dip = Math.abs(Math.sin(tilt)) * Math.min(width / 2, Math.abs(drawerX - x - width / 2) + front.width / 2)
  let bottom = front.top - dip - GAP
  if (room.lift) {
    // The counter is higher than the drawers, and the guide is the lowest sheet over it.
    const { counter, over } = room.lift
    const below = placeOnWindow(framing, { left: counter.left - over, right: counter.right + over, bottom: counter.bottom, top: counter.top + OVER_COUNTER }, CARD_Z - GUIDE_BEHIND, stop)
    const reach = Math.abs(Math.sin(tilt)) * (width / 2)
    if (isList || (x - reach < below.left + below.width && x + width + reach > below.left)) bottom = Math.min(bottom, below.top - reach)
  }
  return { rect: { left: x, top: Math.max(margin, bottom - height), width, height }, drawerX, drawerY: front.top, tilt }
}
