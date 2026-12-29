import type { Rect } from '../papers/rect.ts'
import type { Disc } from './canPlan.ts'
import { SEASON_CAN, type SeriesPlan } from './seriesPlan.ts'

/** The light table with its handle and its feet, in millimeters, and the part of its width at the left of its middle. */
const SIZE = { width: 224, height: 262, left: 119 } as const
/** From the edge of the window, and between the lid and the table, in parts of the smaller side of the window. */
const [EDGE, GAP] = [0.05, 0.05]
/** In a window that is higher than this share of its width, the lid is below the table. It is the same share as for the open can. */
const HIGH = 0.95
/** The lid isn't larger than this part of the height of a high window. */
const LID_HIGH = 0.26

/** The case of a series, and the air between it and its can, in millimeters. */
const [CASE_HEIGHT, AIR] = [200, 10] as const
/** Beside a wide case, the table has at most this part of the width. */
const TABLE_WIDE = 0.55
/** The paper tag with the words, in CSS pixels. The one of a series has one more line, for the switch. */
const TAG = { width: 340, film: 128, series: 160 } as const

/** The places on the window while the light table is out, in CSS pixels. */
export interface BesidePlan {
  /** The middle of the lid. The lid keeps its size. */
  lid: { x: number; y: number }
  /** The middle of the table, and the CSS pixels for one of its millimeters. */
  table: { x: number; y: number; unit: number }
  /** The paper tag with the words is below the things that show the result. */
  tag: Rect
}

/** The lid of the can and the light table beside each other. In a high window, the table is above the lid. @param lid the lid of the open can */
export function planBeside(width: number, height: number, { radius }: Disc): BesidePlan {
  const small = Math.min(width, height)
  const [edge, gap] = [small * EDGE, small * GAP]
  const [tagWidth, tagHeight] = [Math.min(TAG.width, width - 2 * edge), TAG.film]
  if (width < height * HIGH) {
    const low = Math.min(2 * radius, height * LID_HIGH)
    const unit = Math.min((width - 2 * edge) / SIZE.width, (height - 2 * edge - 2 * gap - low - tagHeight) / SIZE.height)
    const top = (height - SIZE.height * unit - 2 * gap - 2 * radius - tagHeight) / 2
    const lid = top + SIZE.height * unit + gap + radius
    return {
      lid: { x: width / 2, y: lid },
      table: { x: (width - SIZE.width * unit) / 2 + SIZE.left * unit, y: top + (SIZE.height * unit) / 2, unit },
      tag: { left: (width - tagWidth) / 2, top: lid + radius + gap, width: tagWidth, height: tagHeight },
    }
  }
  const unit = Math.min((height - 2 * edge) / SIZE.height, (width - 2 * edge - gap - 2 * radius) / SIZE.width)
  // Beside a small lid, the tag has the space up to the table.
  const own = Math.max(2 * radius, Math.min(tagWidth, width - 2 * edge - gap - SIZE.width * unit))
  const left = (width - own - gap - SIZE.width * unit) / 2
  const middle = left + own / 2
  // In a low window, the tag lies on the lower part of the lid.
  const top = Math.max(edge, (height - 2 * radius - gap - tagHeight) / 2)
  return {
    lid: { x: middle, y: top + radius },
    table: { x: left + own + gap + SIZE.left * unit, y: height / 2, unit },
    tag: { left: middle - Math.min(tagWidth, own) / 2, top: Math.min(height - edge - tagHeight, top + 2 * radius + gap), width: Math.min(tagWidth, own), height: tagHeight },
  }
}

/** The places of a series on the window while the light table is out, in CSS pixels. */
export interface SeriesBesidePlan {
  /** CSS pixels for one millimeter of the case and of the can. */
  scale: number
  /** The left lower corner of the shut case. */
  hinge: { left: number; top: number }
  can: Disc
  table: BesidePlan['table']
  tag: Rect
}

/**
 * The shut case with one can, and the light table beside them. The can is below the case or at its right side, where both of them are larger. In a high
 * window, the table is above them.
 *
 * @param caseWidth the width of the case in millimeters
 * @param largest the scale of the open case. The shut one isn't larger.
 */
export function planSeriesBeside(width: number, height: number, caseWidth: number, largest: number): SeriesBesidePlan {
  const small = Math.min(width, height)
  const [edge, gap] = [small * EDGE, small * GAP]
  const isHigh = width < height * HIGH
  const [tagWidth, tagHeight] = [Math.min(TAG.width, width - 2 * edge), TAG.series]
  const wide = Math.min((height - 2 * edge) / SIZE.height, ((width - 2 * edge - gap) * TABLE_WIDE) / SIZE.width)
  const space = isHigh ? { width: width - 2 * edge, height: height * LID_HIGH } : { width: width - 2 * edge - gap - SIZE.width * wide, height: height - 2 * edge - gap - tagHeight }
  const { height: canHeight } = SEASON_CAN
  const groups = [
    { width: Math.max(caseWidth, canHeight), height: CASE_HEIGHT + AIR + canHeight, isBelow: true },
    { width: caseWidth + AIR + canHeight, height: CASE_HEIGHT, isBelow: false },
  ].map((group) => ({ ...group, scale: Math.min(largest, space.width / group.width, space.height / group.height) }))
  const group = groups.reduce((best, each) => (each.scale > best.scale ? each : best))
  const { scale } = group
  const [across, high] = [group.width * scale, group.height * scale]
  const unit = isHigh ? Math.min((width - 2 * edge) / SIZE.width, (height - 2 * edge - 2 * gap - high - tagHeight) / SIZE.height) : wide
  const [tableWidth, tableHeight] = [SIZE.width * unit, SIZE.height * unit]
  const own = isHigh ? Math.max(across, tagWidth) : Math.max(across, Math.min(tagWidth, width - 2 * edge - gap - tableWidth))
  const start = isHigh ? (width - own) / 2 : (width - own - gap - tableWidth) / 2
  const left = start + (own - across) / 2
  const top = isHigh ? (height - tableHeight - 2 * gap - high - tagHeight) / 2 + tableHeight + gap : (height - high - gap - tagHeight) / 2
  const radius = (canHeight / 2) * scale
  return {
    scale,
    hinge: { left: group.isBelow ? left + (across - caseWidth * scale) / 2 : left, top: top + CASE_HEIGHT * scale },
    can: group.isBelow ? { x: left + across / 2, y: top + high - radius, radius } : { x: left + across - radius, y: top + high / 2, radius },
    table: isHigh
      ? { x: (width - tableWidth) / 2 + SIZE.left * unit, y: top - gap - tableHeight / 2, unit }
      : { x: start + own + gap + SIZE.left * unit, y: height / 2, unit },
    tag: { left: start + (own - Math.min(tagWidth, own)) / 2, top: top + high + gap, width: Math.min(tagWidth, own), height: tagHeight },
  }
}

/** The places while the case and its can go beside the light table. The other case of a long series leaves over the left edge first. @param share from 0 to 1 */
export function toBeside(plan: SeriesPlan, { scale, hinge, can }: SeriesBesidePlan, share: number): SeriesPlan {
  const [first, then] = [Math.min(1, share * 2), Math.max(0, share * 2 - 1)]
  const way = plan.other ? then : share
  const mix = (from: number, to: number) => from + (to - from) * way
  return {
    ...plan,
    scale: mix(plan.scale, scale),
    hinge: { left: mix(plan.hinge.left, hinge.left), top: mix(plan.hinge.top, hinge.top) },
    can: { x: mix(plan.can.x, can.x), y: mix(plan.can.y, can.y), radius: mix(plan.can.radius, can.radius) },
    other: plan.other && { ...plan.other, left: plan.other.left - (plan.other.left + plan.other.width + 40) * first },
    behind: mix(plan.behind, 0),
  }
}
