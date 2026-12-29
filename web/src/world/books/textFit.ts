import type { BookView } from 'art-library-client'
import { graphemes } from '../../texts/Formats.ts'

/** The words of the reader on the outside of an item. */
export const textsOf = ({ title, authors }: Pick<BookView, 'title' | 'authors'>): readonly string[] => [title, ...authors]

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

interface TextPart {
  part: string
  space: string
  /** The part before it ends with a hyphen, so this one can't be on the same line. */
  isRest?: boolean
}

/** The parts of a text that stay on one line, and what is between a part and the one before it. */
function partsOf(text: string, isBrokenAtSigns: boolean): TextPart[] {
  const words = text.split(/\s+/).filter(Boolean)
  return words.flatMap((word) => (isBrokenAtSigns ? word.match(SIGNS) ?? [] : [word]).map((part, index) => ({ part, space: index > 0 ? '' : ' ' })))
}

const VOWEL = /[aeiouyàáâãäåæèéêëìíîïòóôõöøœùúûüýаеёиоуыэюяіїє]/iu
/** Two letters that begin a syllable together. */
const TOGETHER = /^(?:[cspgtw]h|qu|[bcdfgkpt][lr]|[бвгдкпстфх][лр])$/iu
/** These letters end a syllable and never begin one. */
const ENDS_SYLLABLE = /[ьъй]/iu
const HAS_SYLLABLES = /^[\p{Script=Latin}\p{Script=Cyrillic}]$/u
/** A line has at least two letters of a word. */
const FEWEST = 2

/** The places where a printer breaks a word: between two syllables, and after a hyphen that is there. The rules are the ones that Latin and Cyrillic words have in common. */
export function syllablesOf(word: string): string[] {
  const letters = graphemes(word)
  const breaks = new Set<number>()
  let lastVowel = -1
  for (const [index, letter] of letters.entries()) {
    if (!HAS_SYLLABLES.test(letter)) {
      if (letter === '-') breaks.add(index + 1)
      lastVowel = -1
      continue
    }
    if (!VOWEL.test(letter)) continue
    const between = index - lastVowel - 1
    if (lastVowel >= 0 && between > 0) {
      const before = letters[index - 1] ?? ''
      const isPair = between > 1 && TOGETHER.test(`${letters[index - 2] ?? ''}${before}`)
      breaks.add(ENDS_SYLLABLE.test(before) ? index : index - (isPair ? 2 : 1))
    }
    lastVowel = index
  }
  const isLetter = (at: number) => HAS_SYLLABLES.test(letters[at] ?? '')
  const places = [...breaks].sort((a, b) => a - b).filter((at) => letters[at - 1] === '-' || Array.from({ length: 2 * FEWEST }, (_, step) => at - FEWEST + step).every(isLetter))
  return [0, ...places].map((from, index) => letters.slice(from, places[index]).join('')).filter(Boolean)
}

/** Breaks a word that is wider than a line at its syllables, with hyphens. A syllable that is too wide stays as it is. */
function hyphenate({ part, space }: TextPart, width: number, measure: (text: string) => number): TextPart[] {
  if (measure(part) <= width) return [{ part, space }]
  const lines: string[] = []
  let line = ''
  const ended = (text: string) => (text.endsWith('-') ? text : `${text}-`)
  const syllables = syllablesOf(part)
  syllables.forEach((syllable, index) => {
    const longer = line + syllable
    if (line && measure(index === syllables.length - 1 ? longer : ended(longer)) > width) {
      lines.push(ended(line))
      line = syllable
    } else line = longer
  })
  return [...lines, line].map((each, index) => ({ part: each, space: index > 0 ? '' : space, isRest: index > 0 }))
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
 * @param isHyphenated a word that is wider than a line breaks at a syllable
 */
export function breakLines(text: string, width: number, count: number, measure: (text: string) => number, isBrokenAtSigns = false, isHyphenated = false): string[] {
  const whole = partsOf(text, isBrokenAtSigns)
  const parts = isHyphenated ? whole.flatMap((part) => hyphenate(part, width, measure)) : whole
  const fill = (limit: number, most = Infinity): string[] => {
    const lines: string[] = []
    for (const { part, space, isRest } of parts) {
      const last = lines.at(-1)
      const longer = `${last ?? ''}${space}${part}`
      if (last !== undefined && (lines.length === most || (!isRest && measure(longer) <= limit))) lines[lines.length - 1] = longer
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
