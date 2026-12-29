/** Says if a picture with these texts must be drawn again, because letters came. Without a text, it is `true` only when the first files of all fonts came. */
export type HasNewLetter = (...texts: readonly string[]) => boolean

/** The first files of all fonts came, and each picture has their letters. */
export const allLetters: HasNewLetter = () => true

/** Some letters came. A picture can show its text in capitals, so a small letter and its capital count as one. */
export function oneOf(letters: string): HasNewLetter {
  // The small form of a letter can have a basic Latin one in it, and that one was always there.
  const found = new Set(Array.from(letters + letters.toLowerCase()).filter((letter) => letter > 'ÿ'))
  return (...texts) => texts.some((text) => Array.from(text + text.toLowerCase()).some((letter) => found.has(letter)))
}
