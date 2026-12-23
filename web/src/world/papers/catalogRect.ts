import { tokens } from '../../design/design.ts'
import type { Framing } from '../framing.ts'
import { drawersOf } from '../objects/furniture.ts'
import type { Room } from '../room.ts'
import type { Rect } from './rect.ts'
import { placeOnWindow } from './slipRect.ts'

/**
 * The index card is above its drawer and in front of the bookcase, so the cart stays visible. In a narrow window, it is in
 * the middle.
 *
 * @param busyBay the part of the bookcase that gets books from the card now, or `null`. The card goes to the other part.
 */
export function catalogRect(framing: Framing, room: Room, drawer: number, busyBay: number | null): Rect {
  const margin = tokens['size.near-margin']
  const width = Math.min(tokens['size.near-card'], framing.width - 2 * margin)
  const height = Math.min(tokens['size.near-card-height'], framing.height - 2 * margin)
  const place = drawersOf(room, tokens)[drawer] ?? { x: 0, y: 0, width: 0, height: 0 }
  const front = placeOnWindow(framing, { left: place.x, right: place.x + place.width, bottom: place.y, top: place.y + place.height }, 0)
  const isWhole = framing.stops.length === 1
  const other = busyBay === null ? undefined : room.bays[(busyBay + 1) % room.bays.length]
  const target = other ? placeOnWindow(framing, { ...other, bottom: 0, top: 0 }, 0) : front
  const middle = isWhole ? target.left + target.width / 2 : framing.width / 2
  const { left: first, width: wide } = placeOnWindow(framing, { ...room.bookcase }, 0)
  const last = (isWhole ? Math.max(first + wide, margin + width) : framing.width - margin) - width
  return {
    left: Math.max(margin, Math.min(last, middle - width / 2)),
    top: Math.max(margin, Math.min(framing.height - height - margin, front.top - height - margin)),
    width,
    height,
  }
}
