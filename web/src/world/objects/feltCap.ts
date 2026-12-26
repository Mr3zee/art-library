import { LatheGeometry, type BufferGeometry } from 'three'
import { points } from './parts.ts'
import { SolidBuilder } from './SolidBuilder.ts'

/** The folds of the soft cloth, in parts of the radius. */
const FOLD = 0.085

/**
 * A cap of soft felt with a rolled brim, as people knit one for a pot. It has a form for the bell with this radius. Its
 * folds and its loose tip show that it is cloth and not metal.
 */
export function feltCap(radius: number): BufferGeometry {
  const r = radius + 2.4
  const geometry = new LatheGeometry(
    points([
      [r - 0.8, 0.4], [r + 1.4, 0.2], [r + 3, 1.6], [r + 3.4, 3.8], [r + 2.4, 5.8], [r + 0.6, 6.4], [r + 0.8, 8], [r + 0.2, 11.4],
      [r - 2.6, 15.4], [r - 7.6, 19.6], [r - 13, 22.4], [r - 17, 23.8], [2.2, 24.4], [1.6, 26.4], [0, 27],
    ]),
    72,
  )
  const position = geometry.getAttribute('position')
  for (let index = 0; index < position.count; index++) {
    const [x, y, z] = [position.getX(index), position.getY(index), position.getZ(index)]
    const angle = Math.atan2(z, x)
    // The brim stays round, so the folds start above it.
    const share = Math.min(1, Math.max(0, (y - 6.4) / 8))
    const fold = 1 + FOLD * share * (Math.sin(angle * 5 + y * 0.12) + 0.6 * Math.sin(angle * 9 - 1.3))
    // The top hangs a little to one side.
    const lean = Math.max(0, y - 15) * 0.32
    position.setXYZ(index, x * fold + lean, y + share * Math.sin(angle * 3 + 0.8) * 0.5, z * fold + lean * 0.4)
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
