import { tokens } from '../../design/design.ts'
import { planDesk } from '../deskPlan.ts'
import type { Framing } from '../framing.ts'

/** The sizes of the sliding door in millimeters. The origin is in the middle of the window for Y, and at the left edge of the door for X. */
export const DOOR = {
  /** The window shows this height of the door, whatever its size is. So the door has the same distance to the camera in each window. */
  height: 440,
  thickness: 30,
  /** The panels repeat from the left edge. The first upright is wider, because it has the bolt and the handle. */
  first: 48,
  stile: 34,
  module: 184,
  modules: 12,
  /** The door is longer than each window up to this shape. A wider one makes the door larger. */
  widest: 2100,
} as const

/** The card in the holder, in its own millimeters: an index card, as at the front desk. */
export const CARD = { width: 200, height: 140, thickness: 1.2, corner: 4 } as const
/** The paper with the reason why nobody opens. */
export const NOTE = { width: 196, height: 92, thickness: 0.6, corner: 1 } as const

/** The visible part of the door during a visit, in CSS pixels. */
const EDGE_PX = 28
/** The left edge of the closed door is so far outside of the window. */
const BEYOND = 4
const NOTE_GAP = 7
/** The hardware at the top keeps this height free. */
const TOP_MM = 52

export interface DoorPlan {
  /** From the camera to the front of the door, in millimeters. */
  distance: number
  /** CSS pixels for one millimeter of the door, and of the card. */
  unit: number
  cardUnit: number
  /** The left edge of the door, from the middle of the window. */
  shut: number
  edge: number
  away: number
  /** The middle of the card, from the left edge of the door and from the middle of its height. */
  holder: { x: number; y: number }
  /** The middle of the note, in millimeters of the card, from the middle of the card. */
  note: { x: number; y: number }
}

export function planDoor(framing: Framing): DoorPlan {
  const { width, height } = framing
  const unit = Math.max(height / DOOR.height, width / DOOR.widest)
  const distance = height / 2 / Math.tan((tokens['scene.lens'] * Math.PI) / 360) / unit
  const half = width / 2 / unit
  const shut = -half - BEYOND
  const cardUnit = planDesk(framing, tokens).unit
  const scale = cardUnit / unit
  // A low window has no space below the card, so the note is beside it.
  const pile = CARD.height + NOTE_GAP + NOTE.height
  const free = height / unit - TOP_MM
  const isBeside = pile * scale > free && width > (CARD.width + NOTE.width) * cardUnit * 1.15
  const low = (pile * scale) / 2 - (CARD.height * scale) / 2
  // The card is in the middle of the window when the note has space below it there. Otherwise it is a little higher.
  const lift = isBeside ? 0 : Math.max(0, Math.min(low, (CARD.height / 2 + NOTE_GAP + NOTE.height) * scale + 6 - height / unit / 2))
  return {
    distance,
    unit,
    cardUnit,
    shut,
    edge: half - EDGE_PX / unit,
    away: half + 34,
    holder: { x: -shut, y: lift },
    note: isBeside ? { x: (CARD.width + NOTE.width) / 2 + 12, y: 0 } : { x: 3, y: -(CARD.height + NOTE.height) / 2 - NOTE_GAP },
  }
}

/** The width of the edge of the door in the room, in CSS pixels, with the side of the door that the reader sees. */
export const EDGE_COVER_PX = EDGE_PX + 10
