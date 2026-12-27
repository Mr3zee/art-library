import type { BufferGeometry } from 'three'
import type { SolidPart } from './objects/SolidBuilder.ts'

export type Triple = [number, number, number]
export type Bounds = readonly [low: number, high: number]

/** A box with any angles in the room, in millimeters. */
export interface Solid {
  center: Triple
  /** The directions of the edges, each with the length 1, one after the other. */
  axes: number[]
  half: Triple
  /** The upright box around it. */
  min: Triple
  max: Triple
}

/** The mark in `userData` of a mesh that is solid but throws no shadow. The collision check looks for it. */
export const SOLID = 'isSolid'

/** The box of one piece of a geometry, in the space of its mesh. */
export interface Piece {
  low: Triple
  high: Triple
  /** The object that the piece belongs to, if another object draws it. */
  owner: string | undefined
}

/** The pieces that a builder or `joinGeometries` lists in the geometry. A geometry without a list is one piece. */
export function piecesOf(geometry: BufferGeometry): Piece[] {
  const position = geometry.getAttribute('position')
  const parts = (geometry.userData['parts'] as SolidPart[] | undefined) ?? [{ start: 0, end: position.count }]
  return parts.map(({ start, end, back, owner }) => {
    const low: Triple = [Infinity, Infinity, Infinity]
    const high: Triple = [-Infinity, -Infinity, -Infinity]
    for (let index = start; index < end; index++) {
      for (const axis of [0, 1, 2] as const) {
        const value = position.getComponent(index, axis)
        low[axis] = Math.min(low[axis], value)
        high[axis] = Math.max(high[axis], value)
      }
    }
    if (back !== undefined) low[2] = Math.min(low[2], back)
    return { low, high, owner }
  })
}

/** @param matrix 16 numbers, column by column, with the same scale in all directions */
export function box(matrix: ArrayLike<number>, low: Readonly<Triple>, high: Readonly<Triple>): Solid {
  const center: Triple = [matrix[12] ?? 0, matrix[13] ?? 0, matrix[14] ?? 0]
  const half: Triple = [0, 0, 0]
  const axes = Array.from({ length: 9 }, () => 0)
  const reach: Triple = [0, 0, 0]
  for (let axis = 0; axis < 3; axis++) {
    const [x = 0, y = 0, z = 0] = [matrix[axis * 4], matrix[axis * 4 + 1], matrix[axis * 4 + 2]]
    const length = Math.hypot(x, y, z) || 1
    const middle = ((low[axis] ?? 0) + (high[axis] ?? 0)) / 2
    const size = (((high[axis] ?? 0) - (low[axis] ?? 0)) / 2) * length
    half[axis as 0] = size
    for (const [at, value] of [x, y, z].entries()) {
      center[at as 0] += value * middle
      axes[axis * 3 + at] = value / length
      reach[at as 0] += Math.abs(value / length) * size
    }
  }
  return {
    center,
    axes,
    half,
    min: [center[0] - reach[0], center[1] - reach[1], center[2] - reach[2]],
    max: [center[0] + reach[0], center[1] + reach[1], center[2] + reach[2]],
  }
}

/**
 * The shortest way that takes two boxes apart, or a number that isn't positive when they don't touch. A thin sheet in the
 * middle of a book is as deep as the way out of the book, and not only as deep as the sheet.
 */
export function depthBetween(a: Solid, b: Solid): number {
  const x = b.center[0] - a.center[0]
  const y = b.center[1] - a.center[1]
  const z = b.center[2] - a.center[2]
  let least = Infinity
  const test = (nx: number, ny: number, nz: number): boolean => {
    const length = Math.hypot(nx, ny, nz)
    // Two parallel edges have no direction between them.
    if (length < 1e-4) return true
    let reach = 0
    for (const { axes, half } of [a, b]) {
      for (let axis = 0; axis < 3; axis++) {
        reach += Math.abs((axes[axis * 3] ?? 0) * nx + (axes[axis * 3 + 1] ?? 0) * ny + (axes[axis * 3 + 2] ?? 0) * nz) * (half[axis as 0])
      }
    }
    least = Math.min(least, (reach - Math.abs(x * nx + y * ny + z * nz)) / length)
    return least > 0
  }
  for (const { axes } of [a, b]) for (let axis = 0; axis < 9; axis += 3) if (!test(axes[axis] ?? 0, axes[axis + 1] ?? 0, axes[axis + 2] ?? 0)) return least
  for (let i = 0; i < 9; i += 3) {
    for (let j = 0; j < 9; j += 3) {
      const [ax = 0, ay = 0, az = 0] = [a.axes[i], a.axes[i + 1], a.axes[i + 2]]
      const [bx = 0, by = 0, bz = 0] = [b.axes[j], b.axes[j + 1], b.axes[j + 2]]
      if (!test(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx)) return least
    }
  }
  return least
}
