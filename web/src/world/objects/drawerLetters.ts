const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** The part of the alphabet of a drawer, as its label and its cards show it. */
export function lettersOf(index: number, count: number): string {
  const letter = (share: number) => LETTERS[Math.min(LETTERS.length - 1, Math.floor(share * LETTERS.length))] ?? ''
  const [first, last] = [letter(index / count), letter((index + 1) / count - 1 / LETTERS.length)]
  return first === last ? first : `${first} – ${last}`
}
