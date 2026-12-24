let segmenter: Intl.Segmenter | null = null

/** The letters as the reader sees them. An emoji of several characters is one letter. */
export function graphemes(text: string): string[] {
  segmenter ??= new Intl.Segmenter()
  return Array.from(segmenter.segment(text), ({ segment }) => segment)
}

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

/**
 * Breaks a text into lines of a similar length. The last line has an ellipsis when the text is too long.
 *
 * @param count the largest number of lines
 */
export function breakLines(text: string, width: number, count: number, measure: (text: string) => number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const fill = (limit: number): string[] => {
    const lines: string[] = []
    for (const word of words) {
      const last = lines.at(-1)
      if (last !== undefined && measure(`${last} ${word}`) <= limit) lines[lines.length - 1] = `${last} ${word}`
      else lines.push(word)
    }
    return lines
  }
  const full = fill(width)
  if (full.length > count) {
    const start = full.slice(0, count - 1)
    return [...start, full.slice(count - 1).join(' ')].map((line) => shorten(line, width, measure))
  }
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
