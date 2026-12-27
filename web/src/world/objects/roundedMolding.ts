import { BufferAttribute, BufferGeometry } from 'three'
import { GRAIN_TILE } from './SolidBuilder.ts'

/**
 * A molding along X whose two ends many hands made round. The wood has one row of points at each side of a round edge, and the light between them is
 * that of a round edge. All faces share their points, because a tall bookcase has hundreds of such moldings, and all of them go to the graphics card in
 * one frame.
 *
 * @param profile the points [z, y] of the molding, from the bottom to the top at the front. It has no sharp corner in sight
 * @param radius the size of the round edge
 */
export function roundedMolding(profile: readonly (readonly [number, number])[], left: number, right: number, radius: number): BufferGeometry {
  const outs = profile.map((_, index) => {
    const [[z0, y0], [z1, y1]] = [profile[Math.max(0, index - 1)] ?? [0, 0], profile[Math.min(profile.length - 1, index + 1)] ?? [0, 0]]
    const length = Math.hypot(z1 - z0, y1 - y0) || 1
    return [(y1 - y0) / length, -(z1 - z0) / length] as const
  })
  const rings = [
    { x: left, side: -1, inset: radius }, { x: left + radius, side: 0, inset: 0 },
    { x: right - radius, side: 0, inset: 0 }, { x: right, side: 1, inset: radius },
  ] as const
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  for (const { x, side, inset } of rings) {
    let way = 0
    profile.forEach(([z, y], index) => {
      const [beforeZ, beforeY] = profile[index - 1] ?? [z, y]
      way += Math.hypot(z - beforeZ, y - beforeY)
      const [nz, ny] = outs[index] ?? [1, 0]
      positions.push(x, y - ny * inset, z - nz * inset)
      normals.push(side, side === 0 ? ny : 0, side === 0 ? nz : 0)
      // `SolidBuilder.add` makes the coordinates smaller, and `molding` has the same ones.
      uvs.push(x / (GRAIN_TILE.length * 0.1), way / (GRAIN_TILE.width * 0.2))
    })
  }
  const count = profile.length
  for (let ring = 0; ring + 1 < rings.length; ring++) {
    for (let index = 0; index + 1 < count; index++) {
      const [a, b] = [ring * count + index, ring * count + index + 1]
      indices.push(a, a + count, b + count, a, b + count, b)
    }
  }
  const last = (rings.length - 1) * count
  for (let index = 1; index + 1 < count; index++) indices.push(0, index, index + 1, last, last + index + 1, last + index)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setIndex(indices)
  return geometry
}

/** Stores the normals in 4 bytes and not in 12. For a geometry that is large and goes to the graphics card in one frame. */
export function packNormals(geometry: BufferGeometry): BufferGeometry {
  const normals = geometry.getAttribute('normal')
  const packed = new Int8Array(normals.count * 4)
  for (let index = 0; index < normals.count; index++) packed.set([normals.getX(index), normals.getY(index), normals.getZ(index)].map((part) => Math.round(part * 127)), index * 4)
  geometry.setAttribute('normal', new BufferAttribute(packed, 4, true))
  return geometry
}
