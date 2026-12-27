import { graphemes } from '../../texts/Formats.ts'

/** The direction of a text is the direction of its first letter with a direction. */
export function directionOf(text: string): 'ltr' | 'rtl' {
  const letter = /\p{L}/u.exec(text)?.[0]
  return letter && /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}]/u.test(letter) ? 'rtl' : 'ltr'
}

/** Remembers the answers: to break a text into lines asks for the same words many times, and the browser shapes the letters each time. */
export function remember(measure: (text: string) => number): (text: string) => number {
  const known = new Map<string, number>()
  return (text) => {
    let width = known.get(text)
    if (width === undefined) known.set(text, (width = measure(text)))
    return width
  }
}

/** Returns the text, or its start with an ellipsis when it is too wide. */
export function shorten(text: string, width: number, measure: (text: string) => number): string {
  const complete = measure(text)
  if (complete <= width) return text
  const letters = graphemes(text)
  let low = 0
  let high = letters.length
  // The letters have similar widths, so the first guess is near to the result.
  let middle = Math.max(1, Math.round((letters.length * width) / complete))
  for (let step = 2; low < high; step *= 2) {
    if (measure(`${letters.slice(0, middle).join('').trimEnd()}…`) <= width) {
      low = middle
      middle = Math.min(low + step, Math.ceil((low + high) / 2))
    } else {
      high = middle - 1
      middle = Math.max(high - step + 1, Math.ceil((low + high) / 2))
    }
  }
  return `${letters.slice(0, low).join('').trimEnd()}…`
}

/** Chinese and Japanese have no spaces, so a line can end after each sign. Only the long mark stays with the sign before it. */
const SIGNS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]ー*|[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu

/** The parts of a text that stay on one line, and what is between a part and the one before it. */
function partsOf(text: string, isBrokenAtSigns: boolean): { part: string; space: string }[] {
  const words = text.split(/\s+/).filter(Boolean)
  return words.flatMap((word) => (isBrokenAtSigns ? word.match(SIGNS) ?? [] : [word]).map((part, index) => ({ part, space: index > 0 ? '' : ' ' })))
}

/**
 * The part of its size that a text needs so that its longest word fits into the width, from `least` to 1.
 *
 * @param measure the width of a text in its full size
 */
export function shareForWords(text: string, width: number, least: number, measure: (text: string) => number): number {
  const longest = Math.max(...partsOf(text, true).map(({ part }) => measure(part)))
  return Math.max(least, Math.min(1, width / longest))
}

/**
 * Breaks a text into lines of a similar length. The last line has an ellipsis when the text is too long.
 *
 * @param count the largest number of lines
 * @param isBrokenAtSigns a line can also end between two Chinese or Japanese signs
 */
export function breakLines(text: string, width: number, count: number, measure: (text: string) => number, isBrokenAtSigns = false): string[] {
  const parts = partsOf(text, isBrokenAtSigns)
  const fill = (limit: number, most = Infinity): string[] => {
    const lines: string[] = []
    for (const { part, space } of parts) {
      const last = lines.at(-1)
      const longer = `${last ?? ''}${space}${part}`
      if (last !== undefined && (lines.length === most || measure(longer) <= limit)) lines[lines.length - 1] = longer
      else lines.push(part)
    }
    return lines
  }
  const full = fill(width)
  // The last line gets all that is left, and it ends with an ellipsis.
  if (full.length > count) return fill(width, count).map((line) => shorten(line, width, measure))
  // The narrowest width with the same number of lines leaves no short word alone.
  let low = width / 3
  let high = width
  for (let step = 0; step < 7 && full.length > 1; step++) {
    const middle = (low + high) / 2
    const lines = fill(middle)
    if (lines.length <= full.length && lines.every((line) => measure(line) <= middle)) high = middle
    else low = middle
  }
  return fill(high).map((line) => shorten(line, width, measure))
}
