const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** The first and the last letter of a drawer. */
export type LetterRange = readonly [first: string, last: string]

/** The part of the alphabet of a drawer. */
export function rangeOf(index: number, count: number): LetterRange {
  const letter = (share: number) => LETTERS[Math.min(LETTERS.length - 1, Math.floor(share * LETTERS.length))] ?? ''
  return [letter(index / count), letter((index + 1) / count - 1 / LETTERS.length)]
}

/** The same as its label and its cards show it. */
export function lettersOf(index: number, count: number): string {
  const [first, last] = rangeOf(index, count)
  return first === last ? first : `${first} – ${last}`
}
