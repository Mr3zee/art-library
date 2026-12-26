import { CatmullRomCurve3, ExtrudeGeometry, Path, Shape, TubeGeometry, Vector3, type BufferGeometry } from 'three'
import { facetsOf } from './roundness.ts'
import { soften } from './soften.ts'

export interface SlabForm {
  width: number
  height: number
  depth: number
  /** The radius of the corners: one number, or the upper left, upper right, lower right, and lower left one. */
  round?: number | readonly [number, number, number, number]
  bevel?: number
  /** The parts of a bevel and of a corner. */
  steps?: number
  /** Round windows as [x, y, radius]. */
  holes?: readonly (readonly [number, number, number])[]
}

/** A plate with round corners and soft edges. Its lower left corner is the origin, and its front is at z = 0. */
export function slab({ width, height, depth, round = 4, bevel = 0.8, steps = 2, holes = [] }: SlabForm): BufferGeometry {
  const edge = Math.min(bevel, depth / 2.2)
  const [upperLeft, upperRight, lowerRight, lowerLeft] = (typeof round === 'number' ? [round, round, round, round] : round).map((radius) => Math.max(0.01, radius - edge)) as [number, number, number, number]
  const [left, bottom, right, top] = [edge, edge, width - edge, height - edge]
  const shape = new Shape()
  shape.moveTo(left + lowerLeft, bottom)
  shape.lineTo(right - lowerRight, bottom)
  shape.absarc(right - lowerRight, bottom + lowerRight, lowerRight, -Math.PI / 2, 0)
  shape.lineTo(right, top - upperRight)
  shape.absarc(right - upperRight, top - upperRight, upperRight, 0, Math.PI / 2)
  shape.lineTo(left + upperLeft, top)
  shape.absarc(left + upperLeft, top - upperLeft, upperLeft, Math.PI / 2, Math.PI)
  shape.lineTo(left, bottom + lowerLeft)
  shape.absarc(left + lowerLeft, bottom + lowerLeft, lowerLeft, Math.PI, Math.PI * 1.5)
  for (const [x, y, radius] of holes) shape.holes.push(new Path().absarc(x, y, radius, 0, Math.PI * 2, true))
  // three.js cuts each arc in two times this number of parts: a corner is a quarter of a circle, and a hole is a complete one.
  const parts = Math.max(3, facetsOf(Math.max(upperLeft, upperRight, lowerRight, lowerLeft)) / 8, ...holes.map(([, , radius]) => facetsOf(radius) / 2))
  return extrude(shape, depth, edge, steps, Math.ceil(parts)).translate(0, 0, -depth)
}

/**
 * Pulls an outline along Z. The back is at z = 0. The bevel makes the outline larger by its size.
 *
 * @param parts a half of the parts of each arc
 */
export function extrude(shape: Shape, depth: number, bevel: number, steps = 2, parts = 4 + steps * 3): BufferGeometry {
  return soften(new ExtrudeGeometry(shape, { depth: Math.max(0.05, depth - 2 * bevel), bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: steps, curveSegments: parts }).translate(0, 0, bevel))
}

/** A round wire, a pipe, or a cable through points of the room. */
export const tube = (points: readonly (readonly [number, number, number])[], radius: number, partsOfOne = 8, sides = Math.max(10, facetsOf(radius))): BufferGeometry =>
  new TubeGeometry(new CatmullRomCurve3(points.map((point) => new Vector3(...point)), false, 'centripetal'), (points.length - 1) * partsOfOne, radius, sides)
