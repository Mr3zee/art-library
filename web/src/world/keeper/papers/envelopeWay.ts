import { smooth } from '../../books/pose.ts'
import type { Rect } from '../../papers/rect.ts'

/** The envelope goes past the edge of the strip with this space, in CSS pixels. */
const GAP = 14
const EDGE = 12
/** Behind the strip, the envelope is so much smaller than the strip that no edge of it is out. */
const HIDDEN = 0.86
/** The parts of the way: from behind the strip to its side, then to the front, and then to the hand. Only beside the strip, the envelope changes its depth. */
const BESIDE = { from: 0.42, to: 0.58 } as const

export interface Spot {
  x: number
  y: number
  z: number
  scale: number
}

export interface BehindStrip {
  strip: Rect
  /** The size of the envelope on the window. */
  size: { width: number; height: number }
  /** The free side of the strip, where the envelope goes past its edge. */
  toward: 'left' | 'right' | 'up' | 'down'
  /** The depths behind the strip and in front of it. */
  behind: number
  front: number
}

const middleOf = ({ left, top, width, height }: Rect) => ({ x: left + width / 2, y: top + height / 2 })
const mix = (from: number, to: number, share: number) => from + (to - from) * share

/** The size of the envelope behind the strip, in parts of its size in the hand. */
export const hiddenScale = (strip: Rect, { width, height }: { width: number; height: number }) => Math.min(1, (HIDDEN * strip.width) / width, (HIDDEN * strip.height) / height)

/** The place beside the strip where the envelope is completely past its edge. */
function placeBeside({ strip, size, toward }: Pick<BehindStrip, 'strip' | 'size' | 'toward'>): { x: number; y: number } {
  const middle = middleOf(strip)
  const [across, down] = [(strip.width + size.width) / 2 + GAP, (strip.height + size.height) / 2 + GAP]
  switch (toward) {
    case 'left': return { ...middle, x: middle.x - across }
    case 'right': return { ...middle, x: middle.x + across }
    case 'up': return { ...middle, y: middle.y - down }
    case 'down': return { ...middle, y: middle.y + down }
  }
}

/**
 * The way between the hand and the place behind the strip. No part of it goes through the strip.
 *
 * @param value from 0 behind the strip to 1 in the hand
 * @param to the middle of the envelope in the hand
 */
export function wayBehind(value: number, to: { x: number; y: number }, plan: BehindStrip): Spot {
  const [hidden, beside] = [middleOf(plan.strip), placeBeside(plan)]
  const [out, near] = [smooth(0, BESIDE.from, value), smooth(BESIDE.to, 1, value)]
  const scale = hiddenScale(plan.strip, plan.size)
  return {
    x: value < BESIDE.to ? mix(hidden.x, beside.x, out) : mix(beside.x, to.x, near),
    y: value < BESIDE.to ? mix(hidden.y, beside.y, out) : mix(beside.y, to.y, near),
    z: mix(plan.behind, plan.front, smooth(BESIDE.from, BESIDE.to, value)),
    scale: mix(scale, 1, smooth(BESIDE.from, 1, value)),
  }
}

/** The width of the sheet in letters of the ledger, and the least width that keeps its words on one page. */
const SHEET = { width: 30, least: 22 } as const
/** A sheet over its strip goes past each edge of it with this space. */
const OVER = 8

export interface SheetPlace {
  strip: Rect
  /** The opposite page, or `null` in a window with one page. */
  page: Rect | null
  screen: { width: number; height: number }
  /** The upper edge of the words at the foot of the pages. */
  foot: number
}

/** The opposite page, when the words of the sheet have space on it. */
const pageForSheet = ({ page }: SheetPlace, letter: number) => (page && page.width - 2 * EDGE >= SHEET.least * letter ? page : null)

/** The width of the sheet with the link. @param letter the size of the letters in CSS pixels */
export function widthOfSheet(place: SheetPlace, letter: number): number {
  const page = pageForSheet(place, letter)
  const most = (page?.width ?? place.screen.width) - 2 * EDGE
  return Math.round(Math.min(most, page ? SHEET.width * letter : Math.max(SHEET.width * letter, place.strip.width + 2 * OVER)))
}

/**
 * Where the sheet with the link lies in the hand: on the opposite page, beside the strip. Without the space for it, the sheet covers the complete strip.
 * So no word of the strip is cut in half.
 *
 * @param height the least height for the words
 */
export function placeSheet(place: SheetPlace, letter: number, height: number): Rect {
  const { strip, screen, foot } = place
  const page = pageForSheet(place, letter)
  const width = widthOfSheet(place, letter)
  const high = Math.round(Math.min(screen.height - 2 * EDGE, page ? height : Math.max(height, strip.height + 2 * OVER)))
  const middle = page ? page.left + page.width / 2 : strip.left + strip.width / 2
  return {
    width,
    height: high,
    left: Math.round(Math.max(EDGE, Math.min(screen.width - EDGE - width, middle - width / 2))),
    top: topBeside(strip, high, page ? foot : Math.max(foot, strip.top + strip.height + OVER), screen),
  }
}

/** The envelope and its strip have their middles at the same height when the foot of the page and the window allow it. */
const topBeside = (strip: Rect, height: number, foot: number, screen: { height: number }) =>
  Math.round(Math.max(EDGE, Math.min(screen.height - EDGE - height, foot - height, strip.top + (strip.height - height) / 2)))

/**
 * Where a sealed envelope waits for the second motion: beside its strip, so the reader sees the words on the strip. In a window with one page, that is
 * above or below it, at the side with more space.
 */
export function placeSealed(size: { width: number; height: number }, { strip, page, screen, foot }: SheetPlace): Rect {
  if (page) {
    const share = Math.min(1, (page.width - 2 * EDGE) / size.width)
    const [width, height] = [Math.round(size.width * share), Math.round(size.height * share)]
    return { width, height, left: Math.round(page.left + (page.width - width) / 2), top: topBeside(strip, height, foot, screen) }
  }
  const [above, below] = [strip.top, screen.height - strip.top - strip.height]
  const free = Math.max(above, below)
  const share = Math.min(1, Math.max(0.3, (free - 2 * EDGE) / size.height))
  const [width, height] = [Math.round(size.width * share), Math.round(size.height * share)]
  const middle = below >= above ? strip.top + strip.height + below / 2 : above / 2
  return { width, height, left: Math.round((screen.width - width) / 2), top: Math.round(middle - height / 2) }
}
