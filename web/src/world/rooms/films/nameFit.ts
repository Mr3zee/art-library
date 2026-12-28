import { breakLines, remember, shareForWords } from '../../books/textFit.ts'

/** The words on the narrow side of a cartridge, in millimeters. */
export const NAME = { width: 37, height: 10, largest: 9, smallest: 3.4 } as const
const LINE = 1.1
/** From one try to the next one. */
const STEP = 0.96

export interface FittedName {
  lines: string[]
  /** The size of the type in millimeters. */
  size: number
}

/**
 * The largest type for a name. A name that would get too small in one line gets a second one. After the smallest size, it ends with "…".
 *
 * @param measure the width of a text with a type of one millimeter
 */
export function fitName(text: string, measure: (text: string) => number): FittedName {
  const width = remember(measure)
  const inOne = Math.min(NAME.largest, NAME.width / Math.max(width(text), 1e-6))
  const [tallest] = [NAME.height / 2 / LINE]
  let best: FittedName | null = inOne >= NAME.smallest ? { lines: [text], size: inOne } : null
  for (let size = tallest; size >= NAME.smallest && size > (best?.size ?? 0); size *= STEP) {
    const lines = breakLines(text, NAME.width / size, 2, width, true)
    if (lines.length < 2 || lines.some((line) => line.endsWith('…') || width(line) * size > NAME.width + 1e-6)) continue
    best = { lines, size }
  }
  if (best) return best
  const { smallest } = NAME
  // One long word has no place for a second line, so it breaks at its syllables.
  const isLongWord = shareForWords(text, NAME.width / smallest, 0, width) < 1
  return { lines: breakLines(text, NAME.width / smallest, 2, width, true, isLongWord), size: smallest }
}

/** The middle of each line from the middle of the label, in millimeters. */
export const placeLines = ({ lines, size }: FittedName) => lines.map((_, line) => (line - (lines.length - 1) / 2) * size * LINE)
