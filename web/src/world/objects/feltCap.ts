import { LatheGeometry, MathUtils, type BufferGeometry } from 'three'
import { points } from './parts.ts'
import { facetsOf } from './roundness.ts'
import { SolidBuilder } from './SolidBuilder.ts'

/** The folds of the soft cloth, in parts of the radius. They go only outward, so the bell doesn't come through them. */
const FOLD = 0.05
/** The outline of the cap over the bell of `bellForm.ts`, in the size of that bell. The cloth lies on the dome and on the button. */
const OUTLINE = [
  [21.8, 0.9], [23, 0.6], [24.4, 1.9], [24.8, 3.8], [23.8, 5.8], [22, 6.4], [22.2, 8], [21.4, 11.4], [18.8, 15.6], [14.4, 19.8], [9.8, 22.8],
  [7.2, 25], [6.3, 27.6], [6.4, 30], [6.1, 31.8], [4.8, 33.1], [2.4, 34.1], [1.3, 35], [0, 35.4],
] as const
/** The height of the brim over the foot of the bell, in millimeters. */
const ON_BELL = 2.4
/** The brim goes over the button, so the cap doesn't touch the bell on its way. */
const LIFT = 29

const smooth = MathUtils.smoothstep

/**
 * The place and the form of the cap on its way.
 *
 * @param cover 0 beside the bell, and 1 on the bell
 * @param size the size of the bell, as a part of the one of `bellForm.ts`
 */
export function capPose(cover: number, size: number) {
  // The felt is soft: beside the bell, the cap lies flat, and on the bell it takes the form of the bell.
  const full = smooth(cover, 0.05, 0.4)
  const down = smooth(cover, 0.75, 1)
  return {
    /** The part of the way to the bell. */
    way: smooth(cover, 0.25, 0.75),
    y: LIFT * smooth(cover, 0, 0.3) * (1 - down) + ON_BELL * down,
    turn: 0.5 * (1 - full),
    wide: size * (1.12 - 0.12 * full),
    high: size * (0.36 + 0.64 * full),
  }
}

/** A cap of soft felt with a rolled brim, as people knit one for a pot. Its folds and its loose tip show that it is cloth and not metal. */
export function feltCap(): BufferGeometry {
  const geometry = new LatheGeometry(points(OUTLINE.map(([r, y]) => [r, y])), facetsOf(24.8))
  // The cloth has a seam where the circle closes. The reader is in front, so it is at the back.
  geometry.rotateY(Math.PI)
  const position = geometry.getAttribute('position')
  for (let index = 0; index < position.count; index++) {
    const [x, y, z] = [position.getX(index), position.getY(index), position.getZ(index)]
    const angle = Math.atan2(z, x)
    // The brim stays round, so the folds start above it. On the button, the cloth is tight.
    const share = Math.min(1, Math.max(0, (y - 6.4) / 8)) * (1 - 0.8 * smooth(y, 20, 27))
    const fold = 1 + FOLD * share * (1.6 + Math.sin(angle * 5 + y * 0.12) + 0.6 * Math.sin(angle * 9 - 1.3))
    // The tip above the button hangs a little to one side.
    const lean = Math.max(0, y - 33.1) * 0.6
    position.setXYZ(index, x * fold + lean, y, z * fold + lean * 0.4)
  }
  geometry.computeVertexNormals()
  // The cloth of the material has threads of one size.
  const uv = geometry.getAttribute('uv')
  for (let index = 0; index < uv.count; index++) uv.setXY(index, uv.getX(index) * 3, uv.getY(index) * 1)
  return geometry
}

/** The picture of the felt covers a square of this size, in millimeters. All felt of the desk has it: the drawer and the key boards. */
export const FELT_TILE = 15

/** Gives the points of a flat felt the size of its fibers. */
export function layFelt(geometry: BufferGeometry, across: 'y' | 'z'): BufferGeometry {
  const [position, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')]
  for (let index = 0; index < position.count; index++) uv.setXY(index, position.getX(index) / FELT_TILE, (across === 'y' ? position.getY(index) : position.getZ(index)) / FELT_TILE)
  return geometry
}

/** The lining of a drawer. `y` is its upper side. */
export function buildFeltSheet({ x, y, z, width, depth }: { x: number; y: number; z: number; width: number; depth: number }): BufferGeometry {
  const felt = new SolidBuilder()
  felt.block({ x, y: y - 1.1, z, width, height: 1.1, depth, bevel: 0.3, grain: 'x', seed: 5 })
  return layFelt(felt.build(), 'z')
}
