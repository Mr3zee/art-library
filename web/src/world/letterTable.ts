/** One font file in a table that `design/companions/make/letterTables.mjs` makes. Each text is a list of numbers, and the letters have the same order. */
interface PackedFile {
  em: number
  letters: string
  widths: string
  /** Only a table for lines that need the heights of their ink has them. */
  up?: string
  down?: string
  first: string
  second: string
  pairs: string[]
}
/** The files of each font family. */
export type LetterTable = Record<string, PackedFile[]>

/** The letters of one font file. All lengths are in the units of the font, and `em` of them are the size of the letters. */
interface LetterFile {
  em: number
  /** The width of each letter, and how far its ink goes above and below the line. */
  letters: Map<string, { width: number; up: number; down: number; first: number; second: number }>
  /** How much wider a pair of letters is than the two letters alone, by the group of the first letter and the one of the second letter. */
  pairs: number[][]
}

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

function readFile({ em, letters, pairs, ...lists }: PackedFile): LetterFile {
  const [widths, up, down, first, second] = [lists.widths, lists.up ?? '', lists.down ?? '', lists.first, lists.second].map(unpack)
  return {
    em,
    letters: new Map(Array.from(letters, (letter, index) => [letter, { width: widths?.[index] ?? 0, up: up?.[index] ?? 0, down: down?.[index] ?? 0, first: first?.[index] ?? 0, second: second?.[index] ?? 0 }])),
    pairs: pairs.map(unpack),
  }
}

/**
 * Reads the sizes of texts from a table. `measureText` of a browser rounds the letters, so the same title had other lines on another system.
 *
 * @returns the size of a text, or `null` when the font has no such letter. The system gives such a letter, so only the browser knows its size.
 */
export function readSizes(table: LetterTable) {
  const read = new Map<string, LetterFile[]>()
  return (family: string, text: string): TextSize | null => {
    let files = read.get(family)
    if (!files) read.set(family, (files = (table[family] ?? []).map(readFile)))
    const size = { width: 0, up: 0, down: 0 }
    let before: { file: LetterFile; first: number } | null = null
    for (const letter of text.normalize('NFC')) {
      const file = files.find(({ letters }) => letters.has(letter))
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
}
