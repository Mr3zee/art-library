import { smooth } from '../../books/pose.ts'
import { shade } from '../../friends/paperShade.ts'
import { slab } from '../../friends/paperSlab.ts'
import type { Patch } from '../../objects/LiveForm.ts'
import { SEAL, sealOf } from './waxForm.ts'

/** The end of a sealed envelope that is out of the slit, in millimeters. `seal` and `tip` are from its outer edge. */
export const LETTER = { out: 8.4, height: 15, seal: 4.8, radius: 2.9, tip: 5.4 } as const
/** The heights over the page. The envelope goes over the edge of the slit, and its flap lies on it. */
const Z = { shade: 0.055, low: 0.1, paper: 0.24, flap: 0.14 }
const TINT = { paper: 1.06, flap: 1.12 }
/** The envelope comes up from the slit on so many millimeters. */
const RISES = 1.4

/** How much of the envelope is out: 0 is completely behind the strip. */
export interface Letter {
  readonly value: number
}

export interface LetterPlace {
  /** The slit at the outer end of the strip, in millimeters from the fold. */
  slit: number
  /** The side of the slit away from the strip. */
  side: 1 | -1
  /** The middle of the strip above the lower edge of the page. */
  middle: number
  seed: number
}

/** The envelope at the slit in its two materials. `out` tells in each frame how much of it is out. Nothing of it goes back over the strip. */
export function letterAt({ slit, side, middle, seed }: LetterPlace, out: () => number, ground: (x: number) => number): { paper: Patch[]; wax: Patch[] } {
  const { height, radius } = LETTER
  const edge = slit + side * LETTER.out
  const slide = (patch: Patch, isFlat = false): Patch => ({
    ...patch,
    at: (column, row, spot) => {
      patch.at(column, row, spot)
      const far = Math.max(0, (spot.x - slit) * side - LETTER.out * (1 - out()))
      const up = smooth(0, RISES, far)
      spot.x = slit + side * far
      if (isFlat) return
      spot.z = Z.low + spot.z * (0.2 + 0.8 * up)
      spot.tint *= 0.68 + 0.32 * up
    },
  })
  const sheet = { x: Math.min(slit, edge), y: middle - height / 2, width: LETTER.out, height }
  const bends = [0.3, 0.7, RISES].map((far) => slit + side * far)
  const paper = slab({ ...sheet, z: 0, depth: Z.paper, tint: TINT.paper, round: side === 1 ? [0, 0.5] : [0.5, 0], cut: { at: bends, depth: () => 0 } })
  const scale = radius / SEAL.radius
  const wax = sealOf(seed, { crack: 0, size: 1, pressed: 1 }).map((patch): Patch => ({
    ...patch,
    at: (column, row, spot) => {
      patch.at(column, row, spot)
      spot.x = edge - side * LETTER.seal + spot.x * scale
      spot.y = middle + spot.y * scale
      spot.z = Z.paper + Z.flap * 0.5 + spot.z * scale
    },
  }))
  return {
    paper: [slide(shade(sheet, Z.shade, 1.1, 0.6, ground, 0.4), true), ...[...paper, ...flapOf(edge, side, middle)].map((patch) => slide(patch))],
    wax: wax.map((patch) => slide(patch)),
  }
}

/** The flap goes from the two outer corners to its tip below the seal. Its two cut edges throw a thin shadow on the envelope. */
function flapOf(edge: number, side: 1 | -1, middle: number): Patch[] {
  const steps = 10
  const half = (share: number) => (LETTER.height / 2 - 0.35) * (1 - share) ** 0.92
  const high = Z.paper + Z.flap
  const x = (share: number) => edge - side * (0.15 + share * LETTER.tip)
  const face: Patch = {
    columns: steps + 1, rows: 2, out: [0, 0, 1],
    at: (column, row, spot) => { Object.assign(spot, { x: x(column / steps), y: middle + (row === 0 ? -1 : 1) * half(column / steps), z: high, tint: TINT.flap }) },
  }
  /** The rows from the face down to the envelope: how far each one is past the edge, its height, and its brightness. */
  const rows = [[0, high, TINT.flap], [0.12, high - 0.05, 0.94], [0.3, Z.paper + 0.01, 0.68], [0.95, Z.paper + 0.01, TINT.paper]] as const
  const cut = (up: 1 | -1): Patch => ({
    columns: steps + 1, rows: rows.length, out: [0, up * 0.2, 1],
    at: (column, row, spot) => {
      const [past, z, tint] = rows[row] ?? rows[0]
      Object.assign(spot, { x: x(column / steps), y: middle + up * Math.min(LETTER.height / 2 - 0.1, half(column / steps) + past), z, tint })
    },
  })
  return [face, cut(1), cut(-1)]
}
