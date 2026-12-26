import { hash } from '../../design/noise.ts'
import type { Patch } from './LiveForm.ts'
import { ENVELOPE } from './plans.ts'

/** What makes one envelope different from the next one. The rack and the hand show the same envelope. */
export interface EnvelopeStyle {
  /** The length of the flap in parts of the height of the envelope. */
  flap: number
  /** How round its end is, from 0 for a sharp point. */
  tip: number
  tint: number
}

export function styleOf(id: string): EnvelopeStyle {
  const number = Array.from(id).reduce((sum, letter) => (Math.imul(sum, 31) + letter.charCodeAt(0)) | 0, 7)
  return { flap: ENVELOPE.flap - 0.07 * hash(number, 1, 3), tip: 0.05 + 0.22 * hash(number, 2, 3), tint: 0.86 + 0.14 * hash(number, 3, 3) }
}

/** A point at the middle that is a little round: 1 there, and 0 at both ends. @param x from 0 to 1 */
export function pointAt(x: number, tip: number): number {
  const most = Math.hypot(1, tip)
  return (most - Math.hypot(2 * x - 1, tip)) / (most - tip)
}

const COLUMNS = 29
/** The places are closer at the middle, where the edge bends. */
const PLACES = Array.from({ length: COLUMNS }, (_, index) => {
  const share = (2 * index) / (COLUMNS - 1) - 1
  return 0.5 + (Math.sign(share) * Math.abs(share) ** 1.5) / 2
})
export const PAPER_TINT = { body: 0.92, flap: 0.99, line: 0.6 }

/**
 * The back of a shut envelope: the lower flap over the ones of the sides, and the upper flap, which is glued on them. The lower left corner of
 * the envelope is the origin, and its back is the plane z.
 */
export function backOf({ flap, tip, tint }: EnvelopeStyle, z: number): Patch[] {
  const { width, height } = ENVELOPE
  const body = PAPER_TINT.body * tint
  const top = PAPER_TINT.flap * tint
  const strip = (edge: (x: number) => number, from: number, to: number, height: number, tints: readonly [number, number]): Patch => ({
    columns: COLUMNS, rows: 2, out: [0, 0, 1],
    at: (column, row, spot) => {
      const x = PLACES[column] ?? 0
      const away = row === 0 ? from : to
      // At its ends, the strip gets thin, so it stays on the envelope.
      Object.assign(spot, { x: x * width, y: edge(x) + away * Math.min(1, 14 * Math.min(x, 1 - x)), z: z + height, tint: tints[row as 0] })
    },
  })
  const low = (x: number) => 0.3 + height * 0.53 * pointAt(x, 0.1)
  const high = (x: number) => height - 0.3 - height * flap * pointAt(x, tip)
  return [
    // The paper bends away at its right edge. In a stack, this is the line between two envelopes. A thinner line than a pixel would break into dashes.
    { columns: 2, rows: 2, out: [0, 0, 1], at: (column, row, spot) => Object.assign(spot, { x: width - (column === 0 ? 1.1 : 0.05), y: row === 0 ? 0.3 : height - 0.3, z: z + 0.02, tint: body * (column === 0 ? 1 : 0.62) }) },
    strip(low, 0, 1.1, 0.03, [body * 0.76, body]),
    strip(low, -0.35, 0, 0.04, [body, body * 1.07]),
    strip(high, 0, -2, 0.06, [body * 0.62, body]),
    // The paper is a little higher in the middle, where the letter is.
    { columns: COLUMNS, rows: 4, out: [0, 0, 1], at: (column, row, spot) => {
      const x = PLACES[column] ?? 0
      const share = row / 3
      Object.assign(spot, { x: x * width, y: height - 0.3 + (high(x) - height + 0.3) * share, z: z + 0.1 + 0.25 * Math.sin(Math.PI * share) * Math.sin(Math.PI * x), tint: top * (0.93 + 0.07 * Math.min(1, share * 2)) })
    } },
    strip(high, 0.32, 0, 0.36, [top, top * 1.08]),
  ]
}
