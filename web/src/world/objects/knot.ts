import { hash } from '../../design/noise.ts'
import type { FloorPart } from './floorBoard.ts'

/** One point of a knot. It shows the wood of another place of the board: the grain flows around the branch, and the rings of the branch go around its pith. */
export interface KnotPoint {
  x: number
  z: number
  grain: readonly [x: number, z: number]
  /** The brightness, where 1 is the wood of the board. */
  shade: number
}

/** Rings of points around the middle. Each ring has `KNOT_SIDES + 1` points, and its last one is at the place of the first one. */
export type KnotRings = readonly (readonly KnotPoint[])[]

export interface Knot {
  /** The cut branch, and the wood of the board around it. */
  parts: readonly [branch: KnotRings, around: KnotRings]
  /** The place on the board that it needs. */
  place: FloorPart
}

export const KNOT_SIDES = 20
/** A knot is on each third board: the carpenter takes the better boards for a room. */
const SHARE = 0.34

/**
 * The knots of a real board. `upTo` is the end of the kind on a scale from 0 to 1.
 * - The first one is a branch that was alive: its wood is grown together with the board.
 * - The second one is a dead branch, dark and with a black bark.
 * - In the third one, the saw went along the branch, so it is long.
 * - The last one is a twig.
 *
 * @property half the half of its width in millimeters
 * @property long its length, in parts of its width
 * @property turn how far it can turn on the board, in radians
 */
const KINDS = [
  { upTo: 0.5, half: [6, 12], long: [1.1, 1.7], turn: 1.5, wood: [0.62, 0.86], bark: [0.44, 0.6] },
  { upTo: 0.72, half: [5, 9], long: [1.04, 1.4], turn: 1.5, wood: [0.44, 0.6], bark: [0.28, 0.4] },
  { upTo: 0.86, half: [3.6, 5.8], long: [2.6, 4], turn: 0.42, wood: [0.56, 0.76], bark: [0.42, 0.56] },
  { upTo: 1.01, half: [3, 4.2], long: [1.05, 1.5], turn: 1.5, wood: [0.58, 0.78], bark: [0.5, 0.64] },
] as const

/** The rings of points: from the pith to the bark, and from the bark to the straight grain. Each second one is a dark ring of the branch, or a dark line of the grain. */
const BRANCH = [0, 0.16, 0.32, 0.48, 0.64, 0.82, 1] as const
const AROUND = [0, 0.035, 0.08, 0.13, 0.19, 0.26, 0.35, 0.46, 0.6, 0.78, 1] as const
/** How much darker a ring of the branch is than the wood beside it, and a line of the grain beside the bark. */
const DARKER = { ring: 0.42, grain: 0.3 }
/** The grain is straight again so far from the middle, in parts of the size of the knot. */
const REACH = { along: 5.2, across: 3.1 }

/** The line of the grain that is `far` from the middle now, when a branch pushed the lines apart by `push` at the middle and less farther out. */
function lineAt(far: number, push: number, fade: number): number {
  if (far <= push) return 0
  let line = far - push
  for (let step = 0; step < 6; step++) {
    const more = push * Math.exp(-line / fade)
    line = Math.max(0, line - (line + more - far) / (1 - more / fade))
  }
  return line
}

/**
 * The knot of a board, or `null` for a clear board. Its kind, size, form, direction, and darkness come from the seed, so no two boards have the same one.
 *
 * @param seed another number for each board of the floor
 */
export function knotOf({ left, right, back, front }: FloorPart, seed: number): Knot | null {
  const chance = (index: number) => hash(seed, index, 71)
  if (chance(0) > SHARE) return null
  const between = ([least, most]: readonly [number, number], index: number) => least + (most - least) * chance(index)
  const kind = KINDS.find(({ upTo }) => chance(1) < upTo) ?? KINDS[0]
  const half = between(kind.half, 2)
  const long = half * between(kind.long, 3)
  const turn = (chance(4) * 2 - 1) * kind.turn
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  /** The half of its size along the board and across it. */
  const [wide, high] = [Math.hypot(long * cos, half * sin), Math.hypot(long * sin, half * cos)]
  const [reachX, reachZ] = [Math.max(wide * REACH.along, 24), high * REACH.across]
  if (right - left < reachX * 2.4 || front - back < reachZ * 2.1) return null
  const [x, z] = [left + reachX + (right - left - 2 * reachX) * chance(5), back + reachZ + (front - back - 2 * reachZ) * chance(6)]
  const [waveA, waveB, waveC] = [chance(7), chance(8), chance(9)].map((share) => share * Math.PI * 2) as [number, number, number]
  const [wood, bark] = [between(kind.wood, 10), between(kind.bark, 11)]
  /** The pith isn't in the middle. */
  const pith = { x: long * 0.34 * Math.cos(waveC), z: half * 0.34 * Math.sin(waveC) }

  /** The outline of the branch. It never is an exact oval. */
  const barkAt = (angle: number) => {
    const uneven = 1 + 0.11 * Math.sin(angle + waveA) + 0.08 * Math.sin(2 * angle + waveB) + 0.05 * Math.sin(3 * angle + waveC)
    const [along, across] = [Math.cos(angle) * long * uneven, Math.sin(angle) * half * uneven]
    return [along * cos - across * sin, along * sin + across * cos] as const
  }
  const [pithX, pithZ] = [pith.x * cos - pith.z * sin, pith.x * sin + pith.z * cos]
  const ring = <Point>(point: (angle: number, side: number) => Point) => Array.from({ length: KNOT_SIDES + 1 }, (_, side) => point(((side % KNOT_SIDES) / KNOT_SIDES) * Math.PI * 2, side))

  const branch = BRANCH.map((way, index) => ring((angle, side): KnotPoint => {
    const [edgeX, edgeZ] = barkAt(angle)
    const [dx, dz] = [pithX + (edgeX - pithX) * way, pithZ + (edgeZ - pithZ) * way]
    const uneven = 1 + 0.16 * Math.sin(angle + waveB) * way
    // The branch is darkest at its pith.
    const shade = way === 0 ? wood * 0.52 : way === 1 ? bark : wood * (0.84 + 0.3 * way) * (index % 2 === 0 ? 1 - DARKER.ring : 1.12) * uneven
    // The lines of the grain lie around the pith here, so they are the rings of the branch.
    return { x: x + dx, z: z + dz, grain: [x + (side / KNOT_SIDES) * 34, z + 3 + way * Math.min(9, half * 1.7)], shade }
  }))

  const around = AROUND.map((way, index) => ring((angle): KnotPoint => {
    const [edgeX, edgeZ] = barkAt(angle)
    const [endX, endZ] = [Math.cos(angle) * reachX * 0.96, Math.sin(angle) * reachZ * 0.96]
    const [dx, dz] = [edgeX + (endX - edgeX) * way, edgeZ + (endZ - edgeZ) * way]
    // The branch pushed the lines of the grain apart, and they come together again behind it.
    const push = high * 1.05 * Math.exp(-((dx / (wide * 1.7)) ** 2)) * (1 - way ** 3)
    const line = Math.sign(dz) * lineAt(Math.abs(dz), push, high * 1.75)
    // The wood beside a branch is dense and dark, and it runs out along the grain before and behind it.
    const dense = 0.22 * Math.exp(-((dz / (high * 1.35)) ** 2) - Math.max(0, Math.abs(dx) - wide * 0.7) / (wide * 1.5)) * (1 - way ** 2)
    return { x: x + dx, z: z + dz, grain: [x + dx, way === 1 ? z + dz : z + line], shade: way === 0 ? bark : 1 - dense - (index % 2 === 0 ? DARKER.grain * (1 - way) ** 1.5 : 0) }
  }))
  return { parts: [branch, around], place: { left: x - reachX, right: x + reachX, back: z - reachZ, front: z + reachZ } }
}
