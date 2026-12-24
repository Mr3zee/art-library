/**
 * The places of engraved words in one line. Each word is as near to its own place as the other words and the two ends of the line allow.
 *
 * @param words the width of each word and the place for its middle, from left to right
 * @param gap the smallest space between two words
 * @returns the middle of each word, and the size of the letters in parts of their usual size: less than 1 when the line is too short
 */
export function placeWords(words: readonly { width: number; x: number }[], length: number, gap: number): { places: number[]; scale: number } {
  const all = words.reduce((sum, { width }) => sum + width, 0)
  const scale = Math.min(1, Math.max(0, length - gap * (words.length - 1)) / Math.max(all, 1e-6))
  const halves = words.map(({ width }) => (width * scale) / 2)
  // From the left end, a word goes away from the one before it. From the right end, it goes back when the line has no more space.
  let edge = 0
  const pushed = words.map(({ x }, index) => {
    const half = halves[index] ?? 0
    const place = Math.max(x, edge + half)
    edge = place + half + gap
    return place
  })
  edge = length
  const places = pushed.map(() => 0)
  for (let index = words.length - 1; index >= 0; index--) {
    const half = halves[index] ?? 0
    const place = Math.min(pushed[index] ?? 0, edge - half)
    edge = place - half - gap
    places[index] = place
  }
  return { places, scale }
}
