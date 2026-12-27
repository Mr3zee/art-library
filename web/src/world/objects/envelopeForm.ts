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
/** The paper bends away at the two sides, so the right one is dark and the left one is light. In a stack, this is the line between two envelopes. */
const BEND = { width: 1.2 / ENVELOPE.width, left: 1.12, right: 0.6 }
/** The places are closer at the middle, where the edge bends, and at the two sides. */
const PLACES = [
  0, BEND.width,
  ...Array.from({ length: COLUMNS }, (_, index) => {
    const share = (2 * index) / (COLUMNS - 1) - 1
    return 0.5 + (Math.sign(share) * Math.abs(share) ** 1.5) / 2
  }).filter((x) => x > BEND.width && x < 1 - BEND.width),
  1 - BEND.width, 1,
]
export const PAPER_TINT = { body: 0.92, flap: 0.99, line: 0.6 }
/** The heights of the three layers of paper over the plane of the envelope. The upper flap is a little higher in the middle, where the letter is. */
const LAYER = { sides: 0.08, lower: 0.2, flap: 0.28, belly: 0.16 }

/**
 * The back of a shut envelope: the lower flap over the ones of the sides, and the upper flap, which is glued on them. The lower left corner of
 * the envelope is the origin, and its back is the plane z.
 *
 * All flaps are one surface with steps, from the lower edge to the upper one. So no line lies on another paper at the same depth, and no line breaks.
 */
export function backOf({ flap, tip, tint }: EnvelopeStyle, z: number): Patch[] {
  const { width, height } = ENVELOPE
  const body = PAPER_TINT.body * tint
  const top = PAPER_TINT.flap * tint
  const [low, end] = [0.3, height - 0.3]
  const bent = (x: number) => (x < BEND.width ? 1 + (BEND.left - 1) * (1 - x / BEND.width) : x > 1 - BEND.width ? 1 - (1 - BEND.right) * (1 - (1 - x) / BEND.width) : 1)
  /** The places from the lower edge up: how high they are, their layer, and their brightness. */
  const rowsAt = (x: number): readonly (readonly [y: number, z: number, tint: number])[] => {
    // At its ends, a line gets thin, so it stays on the envelope.
    const thin = Math.max(0.001, Math.min(1, 14 * Math.min(x, 1 - x)))
    const edge = end - height * flap * pointAt(x, tip)
    const seam = Math.min(edge, low + height * 0.53 * pointAt(x, 0.1))
    const lit = Math.min(edge, seam + 1.3 * thin)
    const inner = end - edge
    /** The shadow of the upper flap goes over the seam, and over the lower flap where the tip is. */
    const shadeAt = (y: number) => {
      const away = (edge - y) / thin
      return away >= 2.4 ? 1 : away >= 0.9 ? 0.84 + ((away - 0.9) / 1.5) * 0.16 : 0.58 + (Math.max(0, away) / 0.9) * 0.26
    }
    const row = (y: number, z: number, tint: number) => [y, z, tint * shadeAt(y)] as const
    const first = Math.min(low + 0.4, seam)
    const dim = Math.max(first, Math.min(seam - 0.5 * thin, edge - 2.4 * thin))
    const dimmer = Math.max(dim, Math.min(seam - 0.5 * thin, edge - 0.9 * thin))
    const sides = body * 0.95
    return [
      row(low, LAYER.lower, body * 0.9),
      row(first, LAYER.lower, body),
      row(dim, LAYER.lower, body),
      row(dimmer, LAYER.lower, body),
      row(seam, LAYER.lower, body * 1.12),
      row(seam, LAYER.sides, body * 0.72),
      row(lit, LAYER.sides, sides),
      row(Math.max(lit, edge - 2.4 * thin), LAYER.sides, sides),
      row(Math.max(lit, edge - 0.9 * thin), LAYER.sides, sides),
      row(edge, LAYER.sides, sides),
      [edge, LAYER.flap, top * 1.14],
      [edge + Math.min(inner, 0.45 * thin), LAYER.flap, top * 0.97],
      ...[0.33, 0.66].map((share) => [edge + inner * share, LAYER.flap + LAYER.belly * Math.sin(Math.PI * share) * Math.sin(Math.PI * x), top] as const),
      [Math.max(edge, end - 0.5), LAYER.flap, top * 0.96],
      [end, LAYER.flap, top * 1.2],
    ]
  }
  const rows = rowsAt(0.5).length
  return [{
    columns: PLACES.length, rows, out: [0, 0, 1],
    at: (column, row, spot) => {
      const x = PLACES[column] ?? 0
      const [y, over, light] = rowsAt(x)[row] ?? [low, 0, 1]
      Object.assign(spot, { x: x * width, y, z: z + over, tint: light * bent(x) })
    },
  }]
}
