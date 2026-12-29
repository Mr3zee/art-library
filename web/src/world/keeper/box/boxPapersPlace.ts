import type { Rect } from '../../papers/rect.ts'
import { SIGN_SLIP } from '../papers/signSlipPlace.ts'
import { LAMPS, onFace } from './boxPlan.ts'

const GAP = 16
/** The letters of the strip have about this width and height, in parts of their size. */
const LETTER = { width: 0.57, height: 1.32 }
const STRIP = { width: 420, share: 0.86, aside: 34, lines: 8 } as const
const LIST = { width: 560, height: 440 } as const

/**
 * The slip is at the right of the lever, so the reader sees the lever and its words. In a narrow window, and over the paper on the cloth, it is
 * at the lower edge.
 */
export function placeBoxSlip(screen: { width: number; height: number }, isCovered: boolean): Rect {
  const { width, height } = SIGN_SLIP
  const beside = onFace({ left: LAMPS.first - LAMPS.step / 2, right: 0, low: 0, high: 0 }, screen).left
  const isBeside = !isCovered && beside + width + GAP <= screen.width
  const left = isBeside ? beside : (screen.width - width) / 2
  const top = isBeside ? (screen.height - height) / 2 : screen.height - height - GAP
  return { width, height, left: Math.round(left), top: Math.round(top) }
}

/** One of the lists in the hand. It has space for more lines, and it scrolls when that isn't enough. */
export function placeBoxList(screen: { width: number; height: number }): Rect {
  const [width, height] = [Math.min(LIST.width, screen.width - 2 * GAP), Math.round(Math.min(LIST.height, screen.height - 2 * GAP))]
  return { width, height, left: Math.round((screen.width - width) / 2), top: Math.round((screen.height - height) / 2) }
}

/**
 * The printed strip in the hand: a narrow paper in the middle of the window. It is as long as its words, and a very long one scrolls.
 *
 * @param texts the paragraphs of the strip
 * @param size the size of the letters
 */
export function placeBoxStrip(screen: { width: number; height: number }, texts: readonly string[], size: number): Rect {
  const width = Math.min(STRIP.width, screen.width - 2 * GAP)
  const inLine = (width - STRIP.aside) / (size * LETTER.width)
  // Each entry has a line with its name, and some space.
  const lines = STRIP.lines + texts.reduce((sum, text) => sum + Math.ceil(text.length / inLine) + 1.7, 0)
  const height = Math.round(Math.min(lines * size * LETTER.height, screen.height * STRIP.share, screen.height - 2 * GAP))
  return { width, height, left: Math.round((screen.width - width) / 2), top: Math.round((screen.height - height) / 2) }
}
