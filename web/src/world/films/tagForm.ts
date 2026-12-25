import type { BookView } from 'art-library-client'
import { tokens } from '../../design/design.ts'
import { fontFamilies, isFontFamily } from '../../design/fonts.ts'
import { READING_Y } from '../books/spread.ts'
import { breakLines, directionOf, remember } from '../books/textFit.ts'

/** The paper tag of a can in front of the reader, in millimeters. Its upper part stays behind the can. */
export const TAG = {
  width: 118,
  height: 88,
  thick: 0.4,
  /** The space between the back of the can and the shelf, with the tag in the middle of it. */
  behind: 4,
  /** This part of it is below the can when it is out. */
  shown: 48,
} as const

/** The place of the can in front of the reader in a view of any unit: the size of one millimeter, and the middle of the can from the upper edge. */
export function handPlace(diameter: number, width: number, height: number): { scale: number; middle: number } {
  const scale = Math.min((height * tokens['scene.reading-height']) / (diameter + TAG.shown), (width * 0.9) / diameter)
  // The can and its tag together are a little above the middle of the window.
  return { scale, middle: height * READING_Y - (TAG.shown * scale) / 2 }
}

/** The height of the upper edge of the tag over the foot of the can. The complete tag is behind the can at first. @param drop from 0 to 1 */
export function tagTop(diameter: number, drop: number): number {
  const hidden = (diameter + TAG.height) / 2
  return hidden + (TAG.height - TAG.shown - hidden) * drop
}

const FONT_PX = 100
const TITLE_MM = 10
const YEAR_MM = 7.6

/** Draws the title and the year on the lower part of the tag. */
export function drawTag(context: CanvasRenderingContext2D, film: BookView, width: number, height: number) {
  const family = tokens['font.print']
  const font = isFontFamily(family) ? family : 'EB Garamond Variable'
  const write = (text: string, size: number, y: number, weight: number) => {
    context.save()
    context.translate(TAG.width / 2, y)
    context.scale(size / FONT_PX, size / FONT_PX)
    setFont(weight, text)
    context.fillText(text, 0, 0)
    context.restore()
  }
  const setFont = (weight: number, text: string) => {
    context.font = `${String(weight)} ${String(FONT_PX)}px "${font}", ${fontFamilies[font]}`
    context.direction = directionOf(text)
  }
  context.save()
  context.scale(width / TAG.width, height / TAG.height)
  context.fillStyle = tokens['color.paper.card']
  context.fillRect(0, 0, TAG.width, TAG.height)
  context.fillStyle = tokens['color.ink.print']
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  setFont(600, film.title)
  const measure = remember((text) => (context.measureText(text).width / FONT_PX) * TITLE_MM)
  const lines = breakLines(film.title, TAG.width - 14, 2, measure)
  const hasYear = film.year !== null && film.year !== undefined
  // The words are in the middle of the part below the can.
  const middle = TAG.height - TAG.shown / 2 + 1
  const all = lines.length * TITLE_MM * 1.12 + (hasYear ? YEAR_MM * 1.35 : 0)
  lines.forEach((line, index) => { write(line, TITLE_MM, middle - all / 2 + (index + 0.5) * TITLE_MM * 1.12, 600) })
  if (hasYear) write(String(film.year), YEAR_MM, middle + all / 2 - (YEAR_MM * 1.35) / 2, 500)
  context.restore()
}
