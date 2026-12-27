import { BufferAttribute, BufferGeometry } from 'three'
import { GRAIN_TILE } from './SolidBuilder.ts'

const STEPS = 3

/**
 * The end of a molding as many hands made it: its edge is round, and the grain of the molding goes on in it.
 *
 * @param profile the points [z, y] of the molding, from the bottom to the top at the front
 * @param x the place where the wood ends
 * @param side the direction from the molding to its end
 * @param radius the molding itself ends so far before `x`
 */
export function roundEnd(profile: readonly (readonly [number, number])[], x: number, side: 1 | -1, radius: number): BufferGeometry {
  const outs = profile.map((_, index) => {
    const [[z0, y0], [z1, y1]] = [profile[Math.max(0, index - 1)] ?? [0, 0], profile[Math.min(profile.length - 1, index + 1)] ?? [0, 0]]
    const length = Math.hypot(z1 - z0, y1 - y0) || 1
    return [(y1 - y0) / length, -(z1 - z0) / length] as const
  })
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const push = (px: number, z: number, y: number, normal: readonly [number, number, number], along: number) => {
    // `SolidBuilder.add` makes the coordinates smaller, and `molding` has the same ones.
    positions.push(px, y, z)
    normals.push(...normal)
    uvs.push((px + side * along) / (GRAIN_TILE.length * 0.1), 0)
  }
  const count = profile.length
  for (let step = 0; step <= STEPS; step++) {
    const angle = (step / STEPS) * (Math.PI / 2)
    const [out, inset] = [Math.sin(angle) * radius, (1 - Math.cos(angle)) * radius]
    let way = 0
    profile.forEach(([z, y], index) => {
      const [beforeZ, beforeY] = profile[index - 1] ?? [z, y]
      way += Math.hypot(z - beforeZ, y - beforeY)
      const [nz, ny] = outs[index] ?? [1, 0]
      push(x - side * (radius - out), z - nz * inset, y - ny * inset, [side * Math.sin(angle), ny * Math.cos(angle), nz * Math.cos(angle)], 0)
      uvs[uvs.length - 1] = way / (GRAIN_TILE.width * 0.2)
    })
  }
  const last = STEPS * count
  // The flat part of the end.
  const face = positions.length / 3
  const inner = profile.map((_, index) => [positions[(last + index) * 3 + 2] ?? 0, positions[(last + index) * 3 + 1] ?? 0] as const)
  const [middleZ, middleY] = [Math.min(...inner.map(([z]) => z)), inner.reduce((sum, [, y]) => sum + y, 0) / count]
  for (const [z, y] of [[middleZ, middleY] as const, ...inner]) {
    push(x, z, y, [side, 0, 0], 0)
    uvs[uvs.length - 1] = y / (GRAIN_TILE.width * 0.2)
  }
  const triangle = (a: number, b: number, c: number) => { if (side > 0) indices.push(a, b, c); else indices.push(a, c, b) }
  for (let step = 0; step < STEPS; step++) {
    for (let index = 0; index + 1 < count; index++) {
      const [a, b] = [step * count + index, step * count + index + 1]
      triangle(a, a + count, b + count)
      triangle(a, b + count, b)
    }
  }
  for (let index = 1; index < count; index++) triangle(face, face + index + 1, face + index)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setIndex(indices)
  return geometry
}
