import { hash } from '../../design/noise.ts'
import type { FloorPart } from './floorBoard.ts'

/** One point of a knot. The grain of the board flows around the branch, so the point shows the wood of another place. */
export interface KnotPoint {
  x: number
  z: number
  grain: readonly [x: number, z: number]
  /** The brightness, where 1 is the wood of the board. */
  shade: number
}

export interface Knot {
  /** Rings from the pith to the wood of the board. Each ring has `KNOT_SIDES` points. */
  points: KnotPoint[]
  /** The place on the board that it needs. */
  place: FloorPart
}

export const KNOT_SIDES = 20
/** A knot is on each third board: the carpenter takes the better boards for a room. */
const SHARE = 0.34
/** The half of its width in millimeters. */
const SIZE = { least: 3.2, more: 5.6 }
/** The part of the way out to the bark, and the brightness there: the pith, the rings of the branch, the bark, and the darker wood around it. */
const PITH = [[0, 0.3], [0.1, 0.36]] as const
const BARK = [[0.92, 0.4], [1, 0.34], [1.12, 0.6], [1.4, 0.86], [2.1, 1]] as const
const OUTER = 2.1

/**
 * The knot of a board, or `null` for a clear board. Its size, its form, and its rings come from the seed, so no two boards have the same one.
 *
 * @param seed another number for each board of the floor
 */
export function knotOf({ left, right, back, front }: FloorPart, seed: number): Knot | null {
  const chance = (index: number) => hash(seed, index, 71)
  if (chance(0) > SHARE) return null
  const half = SIZE.least + SIZE.more * chance(1) ** 1.6
  const long = half * (1.25 + chance(2) * 1.1)
  const [reachX, reachZ] = [long * OUTER * 1.25, half * OUTER * 1.25]
  if (right - left < reachX * 4 || front - back < reachZ * 2.4) return null
  const [x, z] = [left + reachX + (right - left - 2 * reachX) * chance(3), back + reachZ + (front - back - 2 * reachZ) * chance(4)]
  const rings = 3 + Math.floor(chance(5) * 3)
  const steps = Array.from({ length: rings * 2 }, (_, index) => [0.2 + (0.66 * index) / (rings * 2 - 1) + (chance(20 + index) - 0.5) * 0.05, index % 2 === 0 ? 0.74 + chance(40 + index) * 0.1 : 0.48 + chance(40 + index) * 0.12] as const)
  const turn = (chance(6) - 0.5) * 0.5
  const [waveA, waveB, waveC] = [chance(7), chance(8), chance(9)].map((share) => share * Math.PI * 2) as [number, number, number]
  const points = [...PITH, ...steps, ...BARK].flatMap(([way, shade]) => Array.from({ length: KNOT_SIDES }, (_, side): KnotPoint => {
    const angle = (side / KNOT_SIDES) * Math.PI * 2
    // A branch never is an exact oval. The pith isn't in its middle.
    const uneven = 1 + 0.1 * Math.sin(angle + waveA) + 0.07 * Math.sin(2 * angle + waveB) + 0.04 * Math.sin(3 * angle + waveC)
    const [alongX, alongZ] = [Math.cos(angle) * long * way * uneven, Math.sin(angle) * half * way * uneven]
    const off = Math.max(0, 1 - way) * 0.22
    const [dx, dz] = [alongX * Math.cos(turn) - alongZ * Math.sin(turn) * 0.5 + long * off * Math.cos(waveC), alongX * Math.sin(turn) * 0.5 + alongZ * Math.cos(turn) + half * off * Math.sin(waveC)]
    // The lines of the grain are close together beside the branch.
    const bend = 0.25 + 0.75 * Math.min(1, Math.max(0, (way - 0.9) / (OUTER - 0.9))) ** 0.7
    return { x: x + dx, z: z + dz, grain: [x + dx, z + dz * bend], shade }
  }))
  return { points, place: { left: x - reachX, right: x + reachX, back: z - reachZ, front: z + reachZ } }
}
