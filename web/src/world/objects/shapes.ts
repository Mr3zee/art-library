import { CatmullRomCurve3, ExtrudeGeometry, Path, Shape, TubeGeometry, Vector2, Vector3, type BufferGeometry } from 'three'
import { facetsOf } from './roundness.ts'
import { soften } from './soften.ts'

export interface SlabForm {
  width: number
  height: number
  depth: number
  /** The radius of the corners: one number, or the upper left, upper right, lower right, and lower left one. */
  round?: number | readonly [number, number, number, number]
  bevel?: number
  /** The parts of a bevel. The size of a corner decides how many parts it has. */
  steps?: number
  /** Round windows as [x, y, radius]. */
  holes?: readonly (readonly [number, number, number])[]
}

/** A plate with round corners and soft edges. Its lower left corner is the origin, and its front is at z = 0. */
export function slab({ width, height, depth, round = 4, bevel = 0.8, steps = 2, holes = [] }: SlabForm): BufferGeometry {
  const edge = Math.min(bevel, depth / 2.2)
  const [upperLeft, upperRight, lowerRight, lowerLeft] = (typeof round === 'number' ? [round, round, round, round] : round).map((radius) => Math.max(0.01, radius - edge)) as [number, number, number, number]
  const [left, bottom, right, top] = [edge, edge, width - edge, height - edge]
  const quarter = Math.PI / 2
  const shape = new Shape([
    ...arc(right - lowerRight, bottom + lowerRight, lowerRight, edge, -quarter, quarter),
    ...arc(right - upperRight, top - upperRight, upperRight, edge, 0, quarter),
    ...arc(left + upperLeft, top - upperLeft, upperLeft, edge, quarter, quarter),
    ...arc(left + lowerLeft, bottom + lowerLeft, lowerLeft, edge, 2 * quarter, quarter),
  ])
  // A hole is smaller than its outline by the bevel, and it goes around the other way.
  for (const [x, y, radius] of holes) shape.holes.push(new Path(arc(x, y, radius, 0, 0, -4 * quarter)))
  return extrude(shape, depth, edge, steps).translate(0, 0, -depth)
}

/**
 * The points of an arc. three.js gives all arcs of a shape the same number of parts: the small corners get too many, and a large one too few.
 *
 * @param edge the bevel makes the arc larger by this size
 */
function arc(x: number, y: number, radius: number, edge: number, from: number, turn: number): Vector2[] {
  const parts = Math.max(3, Math.ceil((facetsOf(radius + edge) * Math.abs(turn)) / (2 * Math.PI)))
  return Array.from({ length: parts + 1 }, (_, step) => {
    const angle = from + (turn * step) / parts
    return new Vector2(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius)
  })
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
