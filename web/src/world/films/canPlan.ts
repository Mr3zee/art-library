import type { Rect } from '../papers/rect.ts'

/** The print inspection card in its own units. One unit is about as large on the screen as one millimeter of an open book. */
export const CARD = { width: 128, height: 182 } as const
/** The lower part of the card, where the ink pad lies while the reader writes a line. */
export const CARD_FOOT = 45

/** A disc on the screen, in CSS pixels. */
export interface Disc {
  x: number
  y: number
  radius: number
}

/** The places of the open can on the window, in CSS pixels. */
export interface CanPlan {
  /** The lid with the poster lies at the left side of the can. */
  lid: Disc
  can: Disc
  /** The strip of the leader below the two discs, as far as it is flat enough for a press. Its right end goes up to the reel, see `leaderPath.ts`. */
  leader: Rect
  card: Rect
  /** CSS pixels for one unit of the card. */
  unit: number
}

const GAP = 14
/** The smallest height of the leader that a finger can press. */
const LEADER = 36
/** The largest width of the leader in parts of the radius of the can. */
const WIDEST = 0.4
/** The words "Put back" are below the card. */
const FOOT = 58
/** In a window that is higher than this share of its width, the card is below the discs. */
const HIGH = 0.95

/**
 * Finds the places in a window of each size. In a wide window, the lid, the can, and the card are side by side. In a high one, the card is below
 * the lid and the can. No two of them overlap, and all of them are in the window.
 */
export function planCan(width: number, height: number): CanPlan {
  return width < height * HIGH ? planHigh(width, height) : planWide(width, height)
}

function planWide(width: number, height: number): CanPlan {
  const edge = Math.max(GAP, width * 0.03)
  // The card has the size of the pages of a book, but the discs keep the larger part of the window.
  const unit = Math.min((height * 0.74) / CARD.height, (width * 0.42) / CARD.width)
  const card = { left: width - edge - CARD.width * unit, top: (height - CARD.height * unit) * 0.4, width: CARD.width * unit, height: CARD.height * unit }
  const strip = leaderHeight(width, height)
  const radius = Math.min((card.left - edge - 2 * GAP) / 4, (height * 0.86 - strip - 2 * GAP) / 2)
  // The discs, the gaps, and the card are one group in the middle of the window.
  const free = card.left - edge - 2 * GAP - 4 * radius
  const left = edge + free / 2
  const y = Math.max(GAP + radius, (height - strip - GAP) * 0.46)
  const lid = { x: left + radius, y, radius }
  const can = { x: lid.x + 2 * radius + GAP, y, radius }
  // Next to a small can, the film isn't wider than it can be to get out between the reel and the lip.
  return { lid, can, leader: below(lid, can, Math.max(LEADER, Math.min(strip, radius * WIDEST))), card, unit }
}

function planHigh(width: number, height: number): CanPlan {
  const strip = leaderHeight(width, height)
  const edge = Math.max(8, width * 0.02)
  const radius = Math.min((width - 2 * edge - GAP) / 4, height * 0.14)
  const y = edge + radius
  const lid = { x: width / 2 - GAP / 2 - radius, y, radius }
  const can = { x: width / 2 + GAP / 2 + radius, y, radius }
  const leader = below(lid, can, strip)
  const top = leader.top + leader.height + GAP
  const unit = Math.min((width - 2 * edge) / CARD.width, (height - top - FOOT) / CARD.height)
  return { lid, can, leader, card: { left: (width - CARD.width * unit) / 2, top, width: CARD.width * unit, height: CARD.height * unit }, unit }
}

/** In a narrow window, the strip is lower, so the words and a part of the countdown have a place on it. */
const leaderHeight = (width: number, height: number) => Math.max(LEADER, Math.min(height * 0.07, width * 0.055))

/** The flat part of the strip ends below the left side of the can. From there, it goes up to the reel in a wide bend. */
function below(lid: Disc, can: Disc, height: number): Rect {
  const left = lid.x - lid.radius * 0.92
  return { left, top: lid.y + lid.radius + GAP, width: can.x - can.radius * 0.6 - left, height }
}
