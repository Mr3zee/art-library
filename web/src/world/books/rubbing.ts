import type { Rect } from '../papers/rect.ts'

/** One way of the rubber over a text, to the right or back to the left. */
export type Stroke = Rect & { isBack: boolean }

/** How much of the ink stays as a smear on the paper. */
export const SMEAR = 0.1
/** The rubber goes at most so many times over a text. One of its strokes can be over more than one row. */
const MOST_STROKES = 4

/** The number of the strokes that the rubber needs for the ink of an element. */
export function rowsOfInk(element: Element): number {
  const row = parseFloat(getComputedStyle(element).lineHeight)
  return Math.min(MOST_STROKES, Math.max(1, Math.round(element.getBoundingClientRect().height / row)))
}

/** The space between two boxes of the same line, for example of words in another font. */
const SAME_LINE = 0.5

/**
 * The strokes for a text whose lines have different lengths. Two strokes meet in the middle between their lines, so no foot of a letter stays.
 *
 * @param boxes the boxes of the letters, see `Range.getClientRects`
 */
export function strokesOfLines(boxes: readonly Rect[]): Stroke[] {
  const lines: { left: number; right: number; top: number; bottom: number }[] = []
  for (const { left, top, width, height } of [...boxes].sort((a, b) => a.top + a.height / 2 - b.top - b.height / 2)) {
    if (width === 0) continue
    const line = lines.at(-1)
    if (line && top + height / 2 - (line.top + line.bottom) / 2 < height * SAME_LINE) {
      Object.assign(line, { left: Math.min(line.left, left), right: Math.max(line.right, left + width), top: Math.min(line.top, top), bottom: Math.max(line.bottom, top + height) })
    } else lines.push({ left, right: left + width, top, bottom: top + height })
  }
  return lines.map(({ left, right, top, bottom }, index) => {
    const [before, next] = [lines[index - 1], lines[index + 1]]
    const from = before ? (before.bottom + top) / 2 : top
    return { left, top: from, width: right - left, height: (next ? (bottom + next.top) / 2 : bottom) - from, isBack: index % 2 === 1 }
  })
}

/** The part of a text below one stroke of the rubber. The first stroke goes to the right, the next one to the left, and so on. */
export function strokeOf(box: Rect, strokes: number, index: number): Stroke {
  const height = box.height / strokes
  return { left: box.left, top: box.top + height * index, width: box.width, height, isBack: index % 2 === 1 }
}

/** The parts that still have their ink. @param rubbed the finished strokes, with a part of the present one */
export function restOfInk(box: Rect, strokes: number, rubbed: number): Rect[] {
  return restOfStrokes(Array.from({ length: strokes }, (_, index) => strokeOf(box, strokes, index)), rubbed)
}

/** The parts of these strokes that still have their ink. */
export function restOfStrokes(strokes: readonly Stroke[], rubbed: number): Rect[] {
  return strokes.map(({ isBack, ...stroke }, index): Rect => {
    const gone = Math.min(1, Math.max(0, rubbed - index)) * stroke.width
    return { ...stroke, left: isBack ? stroke.left : stroke.left + gone, width: stroke.width - gone }
  }).filter(({ width }) => width > 0)
}
