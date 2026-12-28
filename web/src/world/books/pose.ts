/** The place of a book in the room: the left end of its foot at the spine, and its angles in radians. */
export interface Pose {
  x: number
  y: number
  z: number
  /** The head comes to the reader. */
  tip: number
  /** The head goes to the left. */
  lean: number
  /** The book turns its front cover to the reader. */
  yaw: number
  /** A book in a drawer is as small as an index card. Everywhere else, this is 1. */
  size: number
}

export const createPose = (): Pose => ({ x: 0, y: 0, z: 0, tip: 0, lean: 0, yaw: 0, size: 1 })

const mix = (from: number, to: number, share: number) => from + (to - from) * share

export function mixPose(target: Pose, from: Pose, to: Pose, share: number, angleShare = share) {
  target.x = mix(from.x, to.x, share)
  target.y = mix(from.y, to.y, share)
  target.z = mix(from.z, to.z, share)
  target.size = mix(from.size, to.size, share)
  target.tip = mix(from.tip, to.tip, angleShare)
  target.lean = mix(from.lean, to.lean, angleShare)
  target.yaw = mix(from.yaw, to.yaw, angleShare)
}

/**
 * The share of the way to the side for a thing that must go up over an edge first. The way up is even, and the way to the side starts softly when
 * the thing is over the edge.
 *
 * @param edge the height of the edge @param way the share of the way up @param from the height at the start @param to the height at the end
 */
export function shareOver(edge: number, way: number, from: number, to: number): number {
  if (from >= edge || to <= edge) return way
  const rise = (edge - from) / (to - from)
  return Math.max(0, (way - rise) / (1 - rise)) ** (1 + rise)
}

/** A soft start and a soft end. */
export function smooth(from: number, to: number, value: number): number {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return share * share * (3 - 2 * share)
}

/**
 * Writes the matrix of a part of a book. The book tips around the front edge of its foot, leans around the left one,
 * and turns around its spine. [dx, dy, dz] is the place of the part in the book.
 *
 * @param shown 1 for a book that is visible, and 0 for a hidden one
 */
export function writePose(array: { [index: number]: number }, index: number, pose: Pose, shown: number, dx: number, dy: number, dz: number) {
  const size = pose.size * shown
  const at = index * 16
  const ct = Math.cos(pose.tip)
  const st = Math.sin(pose.tip)
  const cl = Math.cos(pose.lean)
  const sl = Math.sin(pose.lean)
  const cy = Math.cos(pose.yaw)
  const sy = Math.sin(pose.yaw)
  // The columns of turn * lean * tip.
  const xx = cy * cl
  const xy = sl
  const xz = -sy * cl
  const yx = -cy * sl * ct + sy * st
  const yy = cl * ct
  const yz = sy * sl * ct + cy * st
  const zx = cy * sl * st + sy * ct
  const zy = -cl * st
  const zz = -sy * sl * st + cy * ct
  array[at] = xx * size
  array[at + 1] = xy * size
  array[at + 2] = xz * size
  array[at + 4] = yx * size
  array[at + 5] = yy * size
  array[at + 6] = yz * size
  array[at + 8] = zx * size
  array[at + 9] = zy * size
  array[at + 10] = zz * size
  array[at + 12] = pose.x + (xx * dx + yx * dy + zx * dz) * pose.size
  array[at + 13] = pose.y + (xy * dx + yy * dy + zy * dz) * pose.size
  array[at + 14] = pose.z + (xz * dx + yz * dy + zz * dz) * pose.size
  array[at + 15] = 1
}
