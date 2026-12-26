import { BufferAttribute, BufferGeometry } from 'three'

/** The part of a side of `materials.shade` in which the shadow gets soft, see `createShadeMaterial`. */
const SOFT = { x: 0.09, y: 0.07 }

export interface ShadeBox {
  x: number
  y: number
  z: number
  width: number
  height: number
  /** How wide the soft border is, in millimeters. */
  soft: number
}

/**
 * Soft shadows for `materials.shade`, all in one geometry. The light on the door is a part of its shader and throws no shadow, so the things on
 * the door bring their own one.
 */
export function buildShades(boxes: readonly ShadeBox[]): BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  for (const { x, y, z, width, height, soft } of boxes) {
    const border = Math.min(soft, width / 2, height / 2)
    const lines = (from: number, size: number, part: number) => [[from, 0], [from + border, part], [from + size - border, 1 - part], [from + size, 1]] as const
    const start = positions.length / 3
    for (const [up, v] of lines(y, height, SOFT.y)) {
      for (const [across, u] of lines(x, width, SOFT.x)) {
        positions.push(across, up, z)
        uvs.push(u, v)
      }
    }
    for (let row = 0; row < 3; row++) {
      for (let column = 0; column < 3; column++) {
        const at = start + row * 4 + column
        indices.push(at, at + 1, at + 5, at, at + 5, at + 4)
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setIndex(indices)
  return geometry
}
