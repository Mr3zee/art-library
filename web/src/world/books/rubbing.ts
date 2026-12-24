import type { Rect } from '../papers/rect.ts'

/** How much of the ink stays as a smear on the paper. */
export const SMEAR = 0.1
/** The rubber goes at most so many times over a text. One of its strokes can be over more than one row. */
const MOST_STROKES = 4

/** The number of the strokes that the rubber needs for the ink of an element. */
export function rowsOfInk(element: HTMLElement): number {
  const row = parseFloat(getComputedStyle(element).lineHeight)
  return Math.min(MOST_STROKES, Math.max(1, Math.round(element.getBoundingClientRect().height / row)))
}

/** The part of a text below one stroke of the rubber. The first stroke goes to the right, the next one to the left, and so on. */
export function strokeOf(box: Rect, strokes: number, index: number): Rect & { isBack: boolean } {
  const height = box.height / strokes
  return { left: box.left, top: box.top + height * index, width: box.width, height, isBack: index % 2 === 1 }
}

/** The parts that still have their ink. @param rubbed the finished strokes, with a part of the present one */
export function restOfInk(box: Rect, strokes: number, rubbed: number): Rect[] {
  return Array.from({ length: strokes }, (_, index): Rect => {
    const { isBack, ...stroke } = strokeOf(box, strokes, index)
    const gone = Math.min(1, Math.max(0, rubbed - index)) * stroke.width
    return { ...stroke, left: isBack ? stroke.left : stroke.left + gone, width: stroke.width - gone }
  }).filter(({ width }) => width > 0)
}
