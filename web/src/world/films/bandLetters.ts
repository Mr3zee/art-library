import type { FontFamily } from '../../design/fonts.ts'
import { readSizes, type LetterTable, type TextSize } from '../letterTable.ts'

let sizes: ReturnType<typeof readSizes> | null = null

/** Only the script of the film room has the table. The scripts with the forms and the papers of the films don't need it before the room is there. */
export const setBandLetters = (table: LetterTable) => { sizes = readSizes(table) }

/** The size of a text in the bold letters of a can or a case. The heights count too: with Chromium on Linux, a title was 0.4 mm higher than on a Mac, so it was cut only there. */
export function sizeFromFont(font: FontFamily, text: string): TextSize | null {
  if (!sizes) throw new Error('The sizes of the letters on the cans are not there.')
  return sizes(font, text)
}
