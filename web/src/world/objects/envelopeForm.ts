import { BufferAttribute, BufferGeometry } from 'three'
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

/**
 * What gives an envelope its form. The form is the same at each visit. The id of the letter about a password link has a time in it, and the demo makes
 * this letter again at each start. An account never has two of these letters, so its kind is enough.
 */
export const formOf = ({ id, kind }: { id: string; kind: string }): string => (kind === 'PASSWORD_LINK_USED' ? kind : id)

export function styleOf(form: string): EnvelopeStyle {
  const number = Array.from(form).reduce((sum, letter) => (Math.imul(sum, 31) + letter.charCodeAt(0)) | 0, 7)
  return { flap: ENVELOPE.flap - 0.07 * hash(number, 1, 3), tip: 0.05 + 0.22 * hash(number, 2, 3), tint: 0.86 + 0.14 * hash(number, 3, 3) }
}

/** A point at the middle that is a little round: 1 there, and 0 at both ends. @param x from 0 to 1 */
export function pointAt(x: number, tip: number): number {
  const most = Math.hypot(1, tip)
  return (most - Math.hypot(2 * x - 1, tip)) / (most - tip)
}

/** The sheet comes out of an opening that goes down to this part of the height in the middle. The flap covers it. */
export const MOUTH = ENVELOPE.flap - 0.12
/**
 * The flap of an envelope that somebody opened stands off the paper. This is a part of its complete turn to the back. It is far enough open that the
 * reader sees the dark opening below the whole edge of the flap.
 */
export const AJAR = 0.3

/** The turn of the flap at its fold and at its end, in radians. A finger lifts the end, and the fold follows. @param turn from 0 for a shut flap to 1 */
export function bendOf(turn: number): { fold: number; end: number } {
  const lead = 0.17 * Math.sin(Math.PI * turn)
  return { fold: Math.PI * (turn - lead * 0.6), end: Math.PI * (turn + lead * 0.9) }
}

/** The place of a point of the flap, from its fold. @param down the way along the paper @param long the length of the flap */
export function layFlap({ fold, end }: { fold: number; end: number }, down: number, long: number): { y: number; z: number; angle: number } {
  let [y, z] = [0, 0]
  const steps = 8
  for (let step = 0; step < steps; step++) {
    const angle = fold + (end - fold) * ((step + 0.5) / steps) * (down / long)
    y -= Math.cos(angle) * (down / steps)
    z += Math.sin(angle) * (down / steps)
  }
  return { y, z, angle: fold + (end - fold) * (down / long) }
}

const COLUMNS = 29
/** The paper bends away at the two sides, so the right one is dark and the left one is light. In a stack, this is the line between two envelopes. */
const BEND = { width: 1.2 / ENVELOPE.width, left: 1.12, right: 0.6 }
/** The places are closer at the middle, where the edge bends, and at the two sides. */
export const PLACES = [
  0, BEND.width,
  ...Array.from({ length: COLUMNS }, (_, index) => {
    const share = (2 * index) / (COLUMNS - 1) - 1
    return 0.5 + (Math.sign(share) * Math.abs(share) ** 1.5) / 2
  }).filter((x) => x > BEND.width && x < 1 - BEND.width),
  1 - BEND.width, 1,
]
export const PAPER_TINT = { body: 0.92, flap: 0.99, line: 0.6 }
/**
 * The shadow of a paper on the one below it: the light at a distance from the edge, in parts of the height of the envelope. It is dark at the edge and
 * soft further out. So it is one line in the room, where a millimeter is less than a pixel, and a soft shadow in the hand.
 */
export const UNDER = {
  flap: [[0, 0.6], [0.008, 0.72], [0.02, 0.84], [0.042, 0.94], [0.07, 1]],
  seam: [[0, 0.74], [0.008, 0.82], [0.024, 0.93], [0.05, 1]],
} as const
type Shadow = readonly (readonly [away: number, light: number])[]

export function lightUnder(shadow: Shadow, away: number): number {
  const next = shadow.findIndex(([at]) => at > away)
  if (next < 0) return 1
  const [from = [0, 1], to = [1, 1]] = [shadow[next - 1], shadow[next]]
  return away <= 0 ? (shadow[0]?.[1] ?? 1) : from[1] + ((to[1] - from[1]) * (away - from[0])) / (to[0] - from[0])
}

/** The size of an envelope, in units of the thing that shows it. The lower left corner is the origin. */
export interface EnvelopeSize {
  width: number
  height: number
}

/** A step between two papers has a small slope, in parts of the height. A surface that stands exactly on its edge has no direction for the pattern of the paper. */
const STEP = 0.0023
/** The heights of the layers of paper over the plane of the envelope, in parts of its height. */
const LAYER = { sides: 0.0016, lower: 0.0038, flap: 0.0056 }
/** The light on the paper that the flap covered until now, and in the opening. */
const INSIDE = { lining: 0.36, sheet: 0.4, mouth: 0.7, behind: 0.74 }
/** At its two ends, a line gets thin, so it stays on the envelope. */
const thinAt = (x: number) => Math.max(0.001, Math.min(1, 14 * Math.min(x, 1 - x)))
/** A shut flap lies flat. An open one stands off the paper, and its edge catches the light of the room, which is its outline by night. */
const RIM = { shut: 1.12, open: 1.9, wide: 0.022 }

/** How far a flap is from shut to its place on an opened letter, from 0 to 1. */
const liftOf = (turn: number) => Math.min(1, turn / AJAR)
/** How much of its shadow the flap still throws on the envelope, from 0 to 1. A flap that stands up lets the light in, and one that lies behind the envelope throws none. */
const coverOf = (turn: number) => {
  const away = Math.min(1, Math.max(0, (turn - AJAR) / (0.75 - AJAR)))
  return 1 - away * away * (3 - 2 * away)
}
/** @param stacked from 0 to 1: the envelope stands with others, so its bent sides show where it ends */
const bent = (x: number, stacked: number) => {
  const side = x < BEND.width ? (BEND.left - 1) * (1 - x / BEND.width) : x > 1 - BEND.width ? (BEND.right - 1) * (1 - (1 - x) / BEND.width) : 0
  return 1 + side * stacked
}

/** The parts of an envelope that change while its flap turns. */
export interface EnvelopeState {
  /** From 0 for a shut flap to 1 for a flap that lies behind the envelope, see `bendOf`. */
  turn: number
  stacked: number
}

/**
 * The back of an envelope without its flap, from its lower edge to the opening: the lower flap lies over the ones of the sides. It is one surface, so no line
 * lies on another paper at the same depth, and no line breaks.
 *
 * @param z the plane of the paper
 */
export function bodyOf({ flap, tip, tint }: EnvelopeStyle, { width, height }: EnvelopeSize, z: number, state: EnvelopeState): Patch {
  const body = PAPER_TINT.body * tint
  const [low, end] = [0.006 * height, 0.994 * height]
  const rowsAt = (x: number): readonly (readonly [y: number, z: number, tint: number])[] => {
    const thin = thinAt(x)
    const long = thin * height
    const mouth = end - height * MOUTH * pointAt(x, 0.04)
    const seam = Math.min(mouth, low + height * 0.53 * pointAt(x, 0.1))
    const edge = end - height * flap * pointAt(x, tip)
    const [open, cover] = [liftOf(state.turn), coverOf(state.turn)]
    const first = Math.min(low + 0.008 * height, seam)
    /** The shadow of the shut flap, or the one of the open flap over the whole length of the opening. */
    const shadeAt = (y: number) => {
      const shut = y >= edge ? 0.9 : lightUnder(UNDER.flap, (edge - y) / long)
      const raised = 1 - (1 - INSIDE.mouth) * Math.exp(-(Math.max(0, mouth - y) / (0.055 * long)))
      return 1 - (1 - (shut + (raised - shut) * open)) * cover
    }
    const row = (y: number, up: number, light: number) => [y, z + up * height, body * light * shadeAt(y)] as const
    const within = (y: number, from: number, to: number) => Math.max(from, Math.min(to, y))
    const lines = [...UNDER.flap.map(([away]) => edge - away * long), ...[0.02, 0.05, 0.1].map((away) => mouth - away * long)]
    const step = Math.min(mouth, seam + STEP * long)
    const above = [...lines, ...UNDER.seam.slice(1).map(([away]) => seam + away * long)].map((y) => within(y, step, mouth)).sort((a, b) => a - b)
    return [
      row(low, LAYER.lower, 0.9),
      ...lines.map((y) => within(y, first, seam)).sort((a, b) => a - b).map((y) => row(y, LAYER.lower, 1)),
      row(within(seam - 0.01 * long, first, seam), LAYER.lower, 1),
      row(seam, LAYER.lower, 1.08),
      row(step, LAYER.sides, 0.95 * lightUnder(UNDER.seam, 0)),
      ...above.map((y) => row(y, LAYER.sides, 0.95 * lightUnder(UNDER.seam, (y - seam) / long))),
      row(mouth, LAYER.sides, 0.95 * lightUnder(UNDER.seam, (mouth - seam) / long)),
    ]
  }
  return {
    columns: PLACES.length, rows: rowsAt(0.5).length, out: [0, 0, 1],
    at: (column, row, spot) => {
      const x = PLACES[column] ?? 0
      const [y, up, light] = rowsAt(x)[row] ?? [low, 0, 1]
      Object.assign(spot, { x: x * width, y, z: up, tint: light * bent(x, state.stacked) })
    },
  }
}

/** The dark opening of an envelope in the rack, with the sheet in it. */
export function openingOf({ tint }: EnvelopeStyle, { width, height }: EnvelopeSize, z: number): Patch {
  const end = 0.994 * height
  return {
    columns: PLACES.length, rows: 4, out: [0, 0, 1],
    at: (column, row, spot) => {
      const x = PLACES[column] ?? 0
      const mouth = end - height * MOUTH * pointAt(x, 0.04)
      const top = Math.max(mouth, end - 0.02 * height)
      const [y, light] = ([[mouth, INSIDE.sheet], [top, INSIDE.sheet * 0.8], [top, INSIDE.lining * 0.7], [end, INSIDE.lining * 0.7]] as const)[row as 0]
      Object.assign(spot, { x: x * width, y, z: z + LAYER.sides * height, tint: light * tint })
    },
  }
}

/** The shadow of the opening on the paper behind it goes up so far from the edge, in parts of the height. */
const MOUTH_SHADE = 0.04
/** The rows of this shadow: one below the edge, where the envelope covers it, the edge, and its outer end. */
const SHADE_ROWS = [[-0.01, 1], [0, 1], [1, 0]] as const

/**
 * The shadow that the edge of the opening throws on the sheet in the envelope. It belongs to the envelope, so it goes over the sheet when the envelope goes down.
 * The material is the one of `createShadeMaterial`: it is dark where `uv.y` is 0.07, and it has no shadow where it is 0. The sheet lies close behind the edge, so
 * this shadow is a light one.
 */
export function mouthShade({ width, height }: EnvelopeSize, z: number): BufferGeometry {
  const end = 0.994 * height
  const [positions, uvs, indices]: [number[], number[], number[]] = [[], [], []]
  for (const [row, [out, dark]] of SHADE_ROWS.entries()) {
    for (const [column, x] of PLACES.entries()) {
      const thin = thinAt(x)
      const mouth = end - height * MOUTH * pointAt(x, 0.04)
      positions.push(x * width, Math.min(end, mouth + out * MOUTH_SHADE * height * thin), z)
      uvs.push(0.5, 0.036 * dark * thin)
      if (row === 0 || column === 0) continue
      const at = row * PLACES.length + column
      const below = at - PLACES.length
      indices.push(below - 1, below, at, below - 1, at, at - 1)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setIndex(indices)
  return geometry
}

/** The inner side of the back of an envelope, from its fold down: dark in the fold, light below the opening, and darker where less light comes in. */
const DEPTHS = [[0.006, 0.4], [0.014, 0.6], [0.05, 0.72], [0.3, 0.68], [0.6, 0.5], [0.994, 0.42]] as const
export const liningOf = ({ tint }: EnvelopeStyle, { width, height }: EnvelopeSize, z: number): Patch => ({
  columns: 2, rows: DEPTHS.length, out: [0, 0, 1],
  at: (column, row, spot) => {
    const [down, light] = DEPTHS[row] ?? DEPTHS[0]
    Object.assign(spot, { x: (0.004 + 0.992 * column) * width, y: (1 - down) * height, z, tint: light * tint })
  },
})

/** The light on the sheet in the envelope while the flap goes up. In front of the reader, it has all of it. */
export const lightOnSheet = (turn: number) => INSIDE.sheet + (1 - INSIDE.sheet) * Math.min(1, Math.max(0, (turn - AJAR) / (0.85 - AJAR)))

/** The rows of the flap from its fold to its edge. The last ones are the rim. */
const FLAP_ROWS = [0, 0.04, 0.16, 0.3, 0.44, 0.58, 0.72, 0.86, 1]
/** The rows of its inner side from the fold to the gum. Two more rows are the edge of the gum, so this edge follows the edge of the flap. */
const LINED_ROWS = [0, 0.06, 0.25, 0.45, 0.65, 0.85, 1]
const LINING = 0.78
/** The bare strip with the gum, in parts of the height: its width, and the soft edge of the lining. */
const GUM = { wide: 0.05, edge: 0.004, light: 0.92 }

/**
 * The flap on its fold at the upper edge: its outer side, and the inner one with the lining and the bare strip of the gum. It bends while a finger lifts it, so
 * it asks for its state in each frame.
 */
export function flapOf({ flap, tip, tint }: EnvelopeStyle, { width, height }: EnvelopeSize, z: number, state: () => EnvelopeState): Patch[] {
  const [long, end] = [height * flap, 0.994 * height]
  const side = (out: number, rowsOf: (own: number) => readonly number[], light: (toEdge: number, share: number, open: number) => number): Patch => ({
    columns: PLACES.length, rows: FLAP_ROWS.length + 1, out: [0, 0, out],
    at: (column, row, spot) => {
      const { turn, stacked } = state()
      const x = PLACES[column] ?? 0
      const own = long * pointAt(x, tip)
      const down = rowsOf(own)[row] ?? own
      const { y, z: up, angle } = layFlap(bendOf(turn), down, long)
      const over = 0.0011 * height * out
      const open = liftOf(turn)
      Object.assign(spot, {
        x: x * width, y: end + y + Math.sin(angle) * over, z: z + LAYER.flap * height + up + Math.cos(angle) * over,
        tint: tint * light(own - down, long === 0 ? 0 : down / long, open) * bent(x, stacked * (1 - open)),
      })
    },
  })
  const toRim = (own: number) => FLAP_ROWS.map((share) => (own - Math.min(own * 0.12, RIM.wide * height)) * share)
  const toGum = (own: number) => {
    const [lined, bare] = [Math.max(0, own - GUM.wide * height), Math.max(0, own - (GUM.wide - GUM.edge) * height)]
    return [...LINED_ROWS.map((share) => lined * share), bare, bare + (own - bare) * 0.96]
  }
  return [
    side(1, toRim, (toEdge, share, open) => PAPER_TINT.flap * (toEdge <= 1e-6 ? RIM.shut + (RIM.open - RIM.shut) * open : share === 0 ? 1.14 : 1)),
    side(-1, toGum, (toEdge) => (toEdge <= 1e-6 ? 1.06 : toEdge < (GUM.wide - GUM.edge / 2) * height ? GUM.light : LINING)),
  ]
}

/**
 * Turns the normals of a paper that moves near the eye to the reader. It keeps some of its own direction, so its bend shows. Without this, a side that looks to
 * the window has only the cold light of the window, and its color changes.
 *
 * @param from the first point, and `to` the one after the last
 */
export function faceReader(normal: { count: number; getX: (at: number) => number; getY: (at: number) => number; getZ: (at: number) => number; setXYZ: (at: number, x: number, y: number, z: number) => unknown }, from = 0, to = normal.count, own = 0.3) {
  for (let index = from; index < to; index++) {
    const z = normal.getZ(index)
    // A side that looks away stays as it is. At the edge between the two, the change is soft.
    const share = (1 - own) * Math.max(0, Math.min(1, (z + 0.3) / 0.35))
    const [x, y, deep] = [normal.getX(index) * (1 - share), normal.getY(index) * (1 - share), z * (1 - share) + share]
    const length = Math.hypot(x, y, deep) || 1
    normal.setXYZ(index, x / length, y / length, deep / length)
  }
}
