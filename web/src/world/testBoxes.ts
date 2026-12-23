import { Matrix4, Vector3 } from 'three'

/** A box of a book in the room, from the matrix and the size that the graphics card draws. */
export interface Box3D {
  /** The eight corners in millimeters. */
  corners: Vector3[]
  /** The directions of its edges. */
  axes: [Vector3, Vector3, Vector3]
  min: Vector3
  max: Vector3
}

/** @param size the thickness, the height, and the width. The spine is at z = 0, and the book goes back from there. */
export function boxFrom(matrix: ArrayLike<number>, [thickness, height, width]: readonly [number, number, number]): Box3D {
  const transform = new Matrix4().fromArray(matrix)
  const corners = [0, thickness].flatMap((x) => [0, height].flatMap((y) => [-width, 0].map((z) => new Vector3(x, y, z).applyMatrix4(transform))))
  const axes: Box3D['axes'] = [new Vector3(), new Vector3(), new Vector3()]
  transform.extractBasis(...axes)
  return {
    corners,
    axes,
    min: corners.reduce((least, corner) => least.min(corner), new Vector3(Infinity, Infinity, Infinity)),
    max: corners.reduce((most, corner) => most.max(corner), new Vector3(-Infinity, -Infinity, -Infinity)),
  }
}

/** How deep two boxes with any angles are in each other, or a number that isn't positive for the gap between them. */
export function depthOfOverlap(first: Box3D, second: Box3D): number {
  let least = Infinity
  // Most pairs of books are far from each other.
  for (const axis of ['x', 'y', 'z'] as const) {
    least = Math.min(least, Math.min(first.max[axis], second.max[axis]) - Math.max(first.min[axis], second.min[axis]))
    if (least <= 0) return least
  }
  const crossed = first.axes.flatMap((a) => second.axes.map((b) => new Vector3().crossVectors(a, b)))
  for (const axis of [...first.axes, ...second.axes, ...crossed]) {
    // The cross product of two parallel edges has no direction.
    if (axis.lengthSq() < 1e-6) continue
    axis.normalize()
    const [a, b] = [rangeOn(first, axis), rangeOn(second, axis)]
    least = Math.min(least, Math.min(a[1], b[1]) - Math.max(a[0], b[0]))
    if (least <= 0) return least
  }
  return least
}

function rangeOn({ corners }: Box3D, axis: Vector3): [number, number] {
  const values = corners.map((corner) => corner.dot(axis))
  return [Math.min(...values), Math.max(...values)]
}
