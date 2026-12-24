/** One text on a paper: its lines and the size of its letters. */
export interface FittedText {
  lines: string[]
  size: number
}

/** The places after which an address can go on in the next line. */
const BREAKS = /(?<=[@.\-_ ])/

/**
 * Finds the largest letters with which a text fits on a paper. The text is always complete: an address that ends with dots could belong to
 * another person (T-101).
 *
 * @param measure the width of a text with letters of the size 1
 */
export function fitText(text: string, { width, height, size, line }: { width: number; height: number; size: number; line: number }, measure: (text: string) => number): FittedText {
  for (let used = size; ; used *= 0.94) {
    const lines = wrap(text, width / used, measure)
    if (lines.length * used * line <= height || used < size / 40) return { lines, size: used }
  }
}

/** The sizes of the card with the name of a friend, in millimeters. */
export const TENT = {
  width: { least: 134, most: 236 },
  /** The wall above the bookcase is a little higher. */
  height: 88,
  inset: 6,
  line: 1.16,
  /** In a window of 820x600 pixels, the smallest letters have 11 pixels, see `size.page-least`. */
  name: 18,
  address: 15,
  status: 15,
} as const

export interface TentText extends FittedText {
  /** The middle of the first line, from the upper edge. */
  y: number
}

export interface TentPlan {
  width: number
  height: number
  name: TentText
  address: TentText
  /** The middle of the line in pencil, or `null` when the card has no space for it. */
  statusY: number | null
}

/**
 * The card is as large as its texts. The address is always complete, so only an address that is too long even for the largest card has smaller letters.
 *
 * @param hasStatus the card has a line for the number of the loaded books
 * @param measure the width of a printed text with letters of the size 1
 */
export function planTent(name: string, address: string, hasStatus: boolean, measure: (text: string) => number): TentPlan {
  const { inset, line } = TENT
  const wanted = Math.max(measure(name) * TENT.name, measure(address) * TENT.address) + 2 * inset + 0.5
  const width = Math.max(TENT.width.least, Math.min(TENT.width.most, wanted))
  const space = TENT.height - 2 * inset - (hasStatus ? TENT.status * line : 0)
  const inner = width - 2 * inset
  const top = fitText(name, { width: inner, height: TENT.name * line * 1.01, size: TENT.name, line }, measure)
  const nameMm = top.lines.length * top.size * line
  const below = fitText(address, { width: inner, height: space - nameMm, size: TENT.address, line }, measure)
  const addressMm = below.lines.length * below.size * line
  const end = inset + nameMm + addressMm
  return {
    width,
    height: end + (hasStatus ? TENT.status * line : 0) + inset,
    name: { ...top, y: inset + (top.size * line) / 2 },
    address: { ...below, y: inset + nameMm + (below.size * line) / 2 },
    statusY: hasStatus ? end + (TENT.status * line) / 2 : null,
  }
}

function wrap(text: string, limit: number, measure: (text: string) => number): string[] {
  const lines: string[] = []
  let line = ''
  const next = () => {
    if (line.trim()) lines.push(line.trim())
    line = ''
  }
  const fits = (part: string) => measure((line + part).trimEnd()) <= limit
  for (const part of text.split(BREAKS)) {
    if (!fits(part)) next()
    if (fits(part)) line += part
    else {
      // A part that is longer than a line breaks between two letters.
      for (const letter of Array.from(part)) {
        if (!fits(letter)) next()
        line += letter
      }
    }
  }
  next()
  return lines
}
