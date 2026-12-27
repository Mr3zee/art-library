/** The words of one row, in CSS pixels of their paper. */
export interface Row { left: number; right: number; middle: number; height: number }

interface Stroke { path: string; width: number }

/** The pen starts a little before the words, and it stops a little after them, in parts of the height of a letter. */
const BEYOND = 0.12
/** The height of the stroke in the letters: a little below their middle. */
const LOW = 0.06
/** How far the hand goes up and down, and how thick the line of the pen is, with less and with more pressure. */
const HAND = { up: 0.05, thin: 0.05, thick: 0.075 }

/** One line of the pen: thin at its ends, and thicker where the hand presses. @param index each row has its own form */
export function strokesOf({ left, right, middle, height }: Row, index: number): readonly [Stroke, Stroke] {
  const start = Math.max(0, left - height * BEYOND)
  const long = right + height * BEYOND - start
  const y = middle + height * LOW
  const up = height * HAND.up * (index % 2 === 0 ? 1 : -1)
  const at = (share: number, high: number) => `${(start + long * share).toFixed(2)} ${(y + up * high).toFixed(2)}`
  return [
    { path: `M${at(0, 0.6)}C${at(0.2, -1.2)} ${at(0.36, 1.3)} ${at(0.55, 0.2)}S${at(0.86, -1.1)} ${at(1, -0.5)}`, width: height * HAND.thin },
    { path: `M${at(0.55, 0.2)}C${at(0.65, -0.3)} ${at(0.76, -0.85)} ${at(0.9, -0.72)}`, width: height * HAND.thick },
  ]
}
