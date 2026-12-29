import { setSizes } from '../letters.ts'
import type { LetterTable } from '../letterTable.ts'
import tableUrl from './bookLetters.json?url'

/** Loads the widths of the letters on the books with the fonts. They are data beside the font files, so they make no script of the first view larger. */
export async function loadBookLetters(): Promise<void> {
  const answer = await fetch(tableUrl)
  if (answer.ok) setSizes((await answer.json()) as LetterTable)
}
