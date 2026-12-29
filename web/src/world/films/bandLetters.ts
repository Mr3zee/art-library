import type { FontFamily } from '../../design/fonts.ts'

/** The letters of one font file. All lengths are in the units of the font, and `em` of them are the size of the letters. */
interface LetterFile {
  em: number
  /** The width of each letter, and how far its ink goes above and below the line. */
  letters: Map<string, { width: number; up: number; down: number; first: number; second: number }>
  /** How much wider a pair of letters is than the two letters alone, by the group of the first letter and the one of the second letter. */
  pairs: number[][]
}

/** The table of the letters, as `bandLetters.json` has it: the files of each font. */
export type BandLetters = Partial<Record<string, readonly ({ em: number; letters: string; pairs: readonly string[] } & Record<'widths' | 'up' | 'down' | 'first' | 'second', string>)[]>>

/** The size of a text, in parts of the size of its letters. */
export interface TextSize {
  width: number
  /** How far the ink goes above and below the line of the text. */
  up: number
  down: number
}

/** Reads a list of numbers. `5*3` is three times the number 5. */
const unpack = (packed: string) => packed.split(' ').flatMap((run) => {
  const [value = 0, count = 1] = run.split('*').map(Number)
  return Array<number>(count).fill(value)
})

const files = new Map<string, LetterFile[]>()
let table: BandLetters | null = null

/** Only the script of the film room has the table. The scripts with the forms and the papers of the films don't need it before the room is there. */
export function setBandLetters(letters: BandLetters) {
  table = letters
  files.clear()
}

function filesOf(font: FontFamily): LetterFile[] {
  let known = files.get(font)
  if (known) return known
  if (!table) throw new Error('The sizes of the letters on the cans are not there.')
  known = (table[font] ?? []).map(({ em, letters, pairs, ...lists }) => {
    const [widths, up, down, first, second] = [lists.widths, lists.up, lists.down, lists.first, lists.second].map(unpack)
    return {
      em,
      letters: new Map(Array.from(letters, (letter, index) => [letter, { width: widths?.[index] ?? 0, up: up?.[index] ?? 0, down: down?.[index] ?? 0, first: first?.[index] ?? 0, second: second?.[index] ?? 0 }])),
      pairs: pairs.map(unpack),
    }
  })
  files.set(font, known)
  return known
}

/**
 * The size of a text in the bold letters of a can, from the font files. `measureText` of a browser rounds the letters: with Chromium on Linux, a title
 * was 0.4 mm higher than on a Mac, so it was cut only there.
 *
 * @returns `null` when the fonts of the app don't have a letter. The system gives such a letter, so only the browser knows its size.
 */
export function sizeFromFont(font: FontFamily, text: string): TextSize | null {
  const known = filesOf(font)
  const size = { width: 0, up: 0, down: 0 }
  let before: { file: LetterFile; first: number } | null = null
  for (const letter of text.normalize('NFC')) {
    const file = known.find(({ letters }) => letters.has(letter))
    const found = file?.letters.get(letter)
    if (!file || !found) return null
    // Two letters from different files are never a pair.
    const nearer = before?.file === file ? file.pairs[before.first]?.[found.second] ?? 0 : 0
    size.width += (found.width + nearer) / file.em
    size.up = Math.max(size.up, found.up / file.em)
    size.down = Math.max(size.down, found.down / file.em)
    before = { file, first: found.first }
  }
  return size
}
