import type { Rect } from '../papers/rect.ts'
import type { Disc } from './canPlan.ts'
import { SLOT_MM } from './canForm.ts'
import { seasonNumber } from './canShader.ts'
import { CASE_WALL_MM, FRONT_WALL_MM } from './travelCaseForm.ts'

/** The can of a season. Its place in the case is a little wider, see `SLOT_MM`. */
export const SEASON_CAN = { thickness: 19, height: 184, depth: 184 } as const
/** The space in front of the cans and below them. */
export const CAN_IN_CASE = { front: 12, foot: 8 } as const
/** A case for one can has this width, so its title has space. */
const LEAST_WIDTH_MM = 44

/** The width of a case that isn't folded, see `SeriesCase` in `shared/client`. */
export const wholeWidth = (cans: number) => Math.round(Math.max(LEAST_WIDTH_MM, 2 * CASE_WALL_MM + SLOT_MM * cans))

/** The left side of a can in the case. The cans are in the middle of the case. */
export const slotOf = (index: number, cans: number) => (wholeWidth(cans) - SLOT_MM * cans) / 2 + index * SLOT_MM + (SLOT_MM - SEASON_CAN.thickness) / 2

/** Up to so many cans show one poster. More of them show it again, in groups of this usual size. */
const ONE_POSTER = 7
const POSTER_GROUP = 6

/**
 * The second number of the look of a can: which part of the poster its rim has, see `canShader.ts`. A season has no poster of its own, so the cans show the
 * one of the series. In a long case, it stands there more than once. The groups are equally wide, or one can wider at the left, and none has fewer
 * than four cans: a narrower one would show only a cut piece of the poster.
 */
export function posterOnRim(index: number, count: number): number {
  const groups = count <= ONE_POSTER ? 1 : Math.ceil(count / POSTER_GROUP)
  const [least, wider] = [Math.floor(count / groups), count % groups]
  const inWider = wider * (least + 1)
  return index < inWider ? seasonNumber(index % (least + 1), least + 1) : seasonNumber((index - inWider) % least, least)
}

/** A longer series has more cases (P-176). */
export const CANS_OF_CASE = 20
export const caseOfCan = (index: number) => Math.floor(index / CANS_OF_CASE)
export const cansInCase = (all: number, index: number) => Math.max(1, Math.min(CANS_OF_CASE, all - index * CANS_OF_CASE))
/** The open case of a series with this number of cans. @param can the one that is out */
export const shapeOf = (all: number, can: number): SeriesShape => ({ width: wholeWidth(cansInCase(all, caseOfCan(can))), hasOther: all > CANS_OF_CASE })

/** The card of a season and of a series, in the units of the papers. It is as high as the lid. */
export const SERIES_CARD = { width: 137, height: 111 } as const
/** The side of a closed case, which stands beside the open one. */
const SIDE_MM = 186
const HEIGHT_MM = 200
const GAP_MM = 10
/** The lid and the case, with the air between them. */
const ROWS_MM = 2 * HEIGHT_MM + 2
/** The smallest scale of the strip: its smallest letters have 8 mm, and 11 pixels are enough for them. */
const LEAST_SCALE = 1.2
const EDGE = 14
/** A card without space beside the strip lies in front of the lid of the can, which can be on the case. So the case stays this far behind the card. */
const BEHIND_CARD_MM = 9
/** The papers of a film have this scale in a window of 1150 × 650. A card in front of everything isn't larger. */
const LARGEST_UNIT = 2.8

export interface SeriesShape {
  /** The width of the open case in millimeters. */
  width: number
  /** The other cases of a long series stand at the left side of the open one. */
  hasOther: boolean
}

/** The places of the open case on the window, in CSS pixels. */
export interface SeriesPlan {
  /** CSS pixels for one millimeter. */
  scale: number
  /** The lower front edge of the case, where the lid turns. */
  hinge: { left: number; top: number }
  /** The closed case at the left. Its middle is on the edge of the window when there is no space for it. */
  other: Rect | null
  can: Disc
  /** The lid of the can lies at the right side of the can, or on the case when the window has no space there. */
  lid: Disc
  isLidOnCase: boolean
  strip: Rect
  /** The place of the card while it is out. */
  card: Rect
  /** CSS pixels for one unit of the card. */
  unit: number
  /** The card is at the right side of the strip. Otherwise it lies on the open can. */
  isCardBeside: boolean
  /** How far the front of the case is behind the card, in millimeters. */
  behind: number
}

/** The width of both rows without a card, in millimeters. */
export const rowsWidth = ({ width, hasOther }: SeriesShape) => (hasOther ? SIDE_MM + GAP_MM : 0) + width + GAP_MM + SEASON_CAN.depth

/** Finds the places in a window. @param isCardOut the group is further to the left, so the card has its space */
export function planSeries(windowWidth: number, windowHeight: number, shape: SeriesShape, isCardOut: boolean): SeriesPlan {
  const { hasOther } = shape
  const across = windowWidth - 2 * EDGE
  const rows = rowsWidth(shape)
  const high = (windowHeight - 2 * EDGE) / ROWS_MM
  const scale = Math.min(high, Math.max(across / rows, Math.min(LEAST_SCALE, across / 225)))
  const cardWidth = (HEIGHT_MM / SERIES_CARD.height) * SERIES_CARD.width
  const isCardBeside = (rows + GAP_MM + cardWidth) * scale <= across
  const isLidOnCase = !isCardBeside && (rows + GAP_MM + SEASON_CAN.depth) * scale > across
  const group = !isCardOut ? rows : isCardBeside ? rows + GAP_MM + cardWidth : isLidOnCase ? rows : rows + GAP_MM + SEASON_CAN.depth
  // In a narrow window, the case goes out of the left side. The can and the strip stay in the window.
  const right = Math.min(windowWidth - EDGE, (windowWidth + group * scale) / 2) - (group - rows) * scale
  const left = right - rows * scale
  const top = (windowHeight - ROWS_MM * scale) / 2
  const hinge = { left: left + (hasOther ? SIDE_MM + GAP_MM : 0) * scale, top: top + HEIGHT_MM * scale }
  const radius = (SEASON_CAN.depth / 2) * scale
  const can = { x: right - radius, y: top + (HEIGHT_MM / 2) * scale, radius }
  const lid = { ...can, x: isLidOnCase ? can.x - 2 * radius - GAP_MM * scale : can.x + 2 * radius + GAP_MM * scale }
  const stripLeft = Math.max(EDGE, left)
  const strip = { left: stripLeft, top: hinge.top + 2 * scale, width: right - stripLeft, height: HEIGHT_MM * scale }
  const beside = (HEIGHT_MM * scale) / SERIES_CARD.height
  const unit = isCardBeside ? beside : Math.min(across / SERIES_CARD.width, Math.max(beside, LARGEST_UNIT))
  const size = { width: SERIES_CARD.width * unit, height: SERIES_CARD.height * unit }
  const card = isCardBeside
    ? { left: right + GAP_MM * scale, top: strip.top, ...size }
    : { left: Math.max(EDGE, right - size.width), top: Math.max(4, strip.top - 4 - size.height), ...size }
  const other = hasOther ? { left, top, width: SIDE_MM * scale, height: HEIGHT_MM * scale } : null
  return { scale, hinge, other, can, lid, isLidOnCase, strip, card, unit, isCardBeside, behind: isCardBeside ? 0 : BEHIND_CARD_MM }
}

const mixRect = (from: Rect, to: Rect, share: number): Rect => ({
  left: from.left + (to.left - from.left) * share,
  top: from.top + (to.top - from.top) * share,
  width: from.width + (to.width - from.width) * share,
  height: from.height + (to.height - from.height) * share,
})

/** The places while the group makes space for a card. @param share from 0 without a card to 1 with it */
export function planBetween(without: SeriesPlan, withCard: SeriesPlan, share: number): SeriesPlan {
  const mix = (from: number, to: number) => from + (to - from) * share
  const disc = (from: Disc, to: Disc): Disc => ({ x: mix(from.x, to.x), y: mix(from.y, to.y), radius: to.radius })
  return {
    ...withCard,
    hinge: { left: mix(without.hinge.left, withCard.hinge.left), top: mix(without.hinge.top, withCard.hinge.top) },
    other: without.other && withCard.other && mixRect(without.other, withCard.other, share),
    can: disc(without.can, withCard.can),
    lid: disc(without.lid, withCard.lid),
    strip: mixRect(without.strip, withCard.strip, share),
    behind: mix(without.behind, withCard.behind),
  }
}

/** The inner side of the lid is this far in front of its hinge, in millimeters. The strip lies in front of it. */
export const LID_FRONT_MM = FRONT_WALL_MM + 0.5
