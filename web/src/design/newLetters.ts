/** The basic Latin letters, the general punctuation, and the halves of emoji: the first file of each font has them, or no file. */
const NEVER_NEW = [[0, 0xff], [0x2000, 0x206f], [0xd800, 0xdfff]] as const

/** The letters that a text already asked for, by their code. No font of the design has letters above this range. */
const known = new Uint8Array(0x10000)
for (const [first, last] of NEVER_NEW) known.fill(1, first, last + 1)

/** @returns the letters of the text that no text had before, each one time */
export function takeNewLetters(text: string): string {
  const found: number[] = []
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    if (known[code]) continue
    known[code] = 1
    found.push(code)
  }
  return found.map((code) => String.fromCharCode(code)).join('')
}
