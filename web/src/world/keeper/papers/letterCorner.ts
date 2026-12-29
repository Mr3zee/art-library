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

/** The flap goes up and over the outer edge to this angle in radians. It has a fold, so it doesn't lie flat. */
const OPEN = 2.6
/** An open flap needs so much more of the way, so nothing of it stays out of the slit. */
const FLAP_WAY = LETTER.tip + 1
/** The hinge of the flap is at the outer edge, in the middle of its paper. */
const HINGE = Z.paper + Z.flap / 2

export interface Letter {
  /** How much of the envelope is out: 0 is completely behind the strip. */
  readonly out: number
  /** From 0 for a whole seal to 1 for a broken one. */
  readonly crack: number
  /** From 0 for a flap that lies on the envelope to 1 for an open one. */
  readonly open: number
}
/** A sealed envelope that is completely out of the slit. */
export const SEALED: Letter = { out: 1, crack: 0, open: 0 }

export interface LetterPlace {
  /** The slit at the outer end of the strip, in millimeters from the fold. */
  slit: number
  /** The side of the slit away from the strip. */
  side: 1 | -1
  /** The middle of the strip above the lower edge of the page. */
  middle: number
  seed: number
}

/** The envelope at the slit in its two materials. `now` tells in each frame how it is. Nothing of it goes back over the strip. */
export function letterAt({ slit, side, middle, seed }: LetterPlace, now: () => Letter, ground: (x: number) => number): { paper: Patch[]; wax: Patch[] } {
  const { height, radius } = LETTER
  const edge = slit + side * LETTER.out
  const slide = (patch: Patch, isFlat = false): Patch => ({
    ...patch,
    at: (column, row, spot) => {
      patch.at(column, row, spot)
      const { out, open } = now()
      const far = Math.max(0, (spot.x - slit) * side - (LETTER.out + open * FLAP_WAY) * (1 - out))
      const up = smooth(0, RISES, far)
      spot.x = slit + side * far
      if (isFlat) return
      spot.z = Z.low + spot.z * (0.2 + 0.8 * up)
      spot.tint *= 0.68 + 0.32 * up
    },
  })
  /** The flap turns around the outer edge, and the half of the seal on it goes along. */
  const turned = (patch: Patch): Patch => ({
    ...patch,
    at: (column, row, spot) => {
      patch.at(column, row, spot)
      const angle = OPEN * now().open
      const [inside, above] = [(edge - spot.x) * side, spot.z - HINGE]
      spot.x = edge - side * (inside * Math.cos(angle) - above * Math.sin(angle))
      spot.z = HINGE + above * Math.cos(angle) + inside * Math.sin(angle)
    },
  })
  const sheet = { x: Math.min(slit, edge), y: middle - height / 2, width: LETTER.out, height }
  const bends = [0.3, 0.7, RISES].map((far) => slit + side * far)
  const paper = slab({ ...sheet, z: 0, depth: Z.paper, tint: TINT.paper, round: side === 1 ? [0, 0.5] : [0.5, 0], cut: { at: bends, depth: () => 0 } })
  const scale = radius / SEAL.radius
  // It breaks across the envelope: the first two parts are the half at the outer edge, which sticks to the flap.
  const wax = sealOf(seed, { get crack() { return now().crack }, size: 1, pressed: 1 }).map((patch): Patch => ({
    ...patch,
    out: [side * patch.out[1], -side * patch.out[0], patch.out[2]],
    at: (column, row, spot) => {
      patch.at(column, row, spot)
      const { x, y } = spot
      spot.x = edge - side * LETTER.seal + side * y * scale
      spot.y = middle - side * x * scale
      spot.z = Z.paper + Z.flap * 0.5 + spot.z * scale
    },
  }))
  return {
    paper: [slide(shade(sheet, Z.shade, 1.1, 0.6, ground, 0.4), true), ...[...paper, mouthOf(edge, side, middle), ...flapOf(edge, side, middle, now).map(turned)].map((patch) => slide(patch))],
    wax: [...wax.map((patch, index) => slide(index < 2 ? turned(patch) : patch)), ...wax.slice(0, 2).map((patch) => slide(turned(backOf(patch))))],
  }
}

/** The flat lower side of the wax. It is wider than the tip of the flap, so it looks out behind an open one. */
const backOf = (patch: Patch): Patch => ({
  ...patch, out: [0, 0, -1],
  at: (column, row, spot) => {
    patch.at(column, row, spot)
    // On the outer side of the flap, so the flap is in front of it when it is open.
    spot.z = Z.paper + Z.flap
    spot.tint = 0.8
  },
})

const STEPS = 10
/** A half of the height of the flap, from its hinge to its tip. */
const halfOfFlap = (share: number) => (LETTER.height / 2 - 0.35) * (1 - share) ** 0.92

/** The empty inside of the envelope, below the flap. It is darker where the pocket is deeper. The closed flap covers all of it. */
function mouthOf(edge: number, side: 1 | -1, middle: number): Patch {
  return {
    columns: STEPS + 1, rows: 2, out: [0, 0, 1],
    at: (column, row, spot) => {
      const share = column / STEPS
      Object.assign(spot, { x: edge - side * (0.4 + share * (LETTER.tip - 0.6)), y: middle + (row === 0 ? -1 : 1) * Math.max(0, halfOfFlap(share) - 0.25), z: Z.paper + 0.02, tint: 0.3 - 0.2 * share })
    },
  }
}

/** The flap goes from the two outer corners to its tip below the seal. Its two cut edges throw a thin shadow on the envelope. */
function flapOf(edge: number, side: 1 | -1, middle: number, now: () => Letter): Patch[] {
  const steps = STEPS
  const half = halfOfFlap
  const high = Z.paper + Z.flap
  // The wax goes a little into the flap, and not through it.
  const low = high - 0.1
  const x = (share: number) => edge - side * (0.15 + share * LETTER.tip)
  const face: Patch = {
    columns: steps + 1, rows: 2, out: [0, 0, 1],
    at: (column, row, spot) => { Object.assign(spot, { x: x(column / steps), y: middle + (row === 0 ? -1 : 1) * half(column / steps), z: high, tint: TINT.flap }) },
  }
  const inside: Patch = { ...face, out: [0, 0, -1], at: (column, row, spot) => { face.at(column, row, spot); spot.z = low; spot.tint = 0.98 } }
  /** The rows from the face down to the envelope: how far each one is past the edge, its height, and its brightness. */
  const rows = [[0, high, TINT.flap], [0.12, high - 0.05, 0.94], [0.3, Z.paper + 0.01, 0.68], [0.95, Z.paper + 0.01, TINT.paper]] as const
  const cut = (up: 1 | -1): Patch => ({
    columns: steps + 1, rows: rows.length, out: [0, up * 0.2, 1],
    at: (column, row, spot) => {
      const [past, z, tint] = rows[row] ?? rows[0]
      // The shadow stays on the envelope only while the flap lies on it.
      const lies = 1 - smooth(0, 0.12, now().open)
      Object.assign(spot, { x: x(column / steps), y: middle + up * Math.min(LETTER.height / 2 - 0.1, half(column / steps) + past * lies), z: Math.max(z, low * (1 - lies)), tint: TINT.flap + (tint - TINT.flap) * lies })
    },
  })
  return [face, inside, cut(1), cut(-1)]
}
