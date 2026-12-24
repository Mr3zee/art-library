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
