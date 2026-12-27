import { loadLetters } from './design.ts'
import { takeNewLetters } from './newLetters.ts'

/** A text waits for its fonts for this time at most. With a slow font it shows a font of the system, and the room draws it again when the font arrives. */
const LONGEST_WAIT_MS = 2500

/** Only the authors on the page of an open book have italic letters. */
const ITALIC = 'italic 400 16px "EB Garamond Variable"'
/** The italic Latin letters load with the first open book. */
const withoutLatin = (letters: string) => letters.replace(/\p{Script=Latin}/gu, '')

let loading: Promise<unknown> | null = null

/**
 * Loads the files of all fonts for the letters of a text of the reader, before the text is in the room. An English text needs none.
 *
 * @returns `null` when all fonts are there. The promise never fails.
 */
export function bringLetters(text: string): Promise<void> | null {
  const letters = takeNewLetters(text)
  if (letters) {
    // Another text can have the same letters while their files are on the way, so it waits too.
    const all = Promise.allSettled([loading, loadLetters(letters, document.fonts.load(ITALIC, withoutLatin(letters)))])
    loading = all
    void all.then(() => {
      if (loading === all) loading = null
    })
  }
  if (!loading) return null
  return Promise.race([loading, new Promise((resolve) => { setTimeout(resolve, LONGEST_WAIT_MS) })]).then(() => undefined)
}

/** Loads the italic letters of an open book. @returns `null` when they are there. The promise never fails. */
export function bringItalics(text: string): Promise<unknown> | null {
  return document.fonts.check(ITALIC, text) ? null : Promise.allSettled([document.fonts.load(ITALIC, text)])
}

/**
 * The reader writes a letter of another script. All fonts get it, because the text is on another paper later. The field shows no letter of the system
 * while the file is on the way.
 *
 * This listener must run after the ones of React, so it isn't in the capture phase. When no file is missing, the papers are drawn again before the next
 * listener runs. A field that React didn't read yet then gets its old text back, and the new letter is lost.
 */
export function watchWriting() {
  for (const face of document.fonts) if (face.status === 'unloaded') face.display = 'block'
  document.addEventListener('input', ({ target }) => {
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) void bringLetters(target.value)
  })
}
