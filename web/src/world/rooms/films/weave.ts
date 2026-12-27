import { BufferAttribute, BufferGeometry } from 'three'
import { hash } from '../../../design/noise.ts'

/** The distance from one thread to the next one, in millimeters: the upright threads, and the ones that go across. */
export const THREAD = { warp: 0.56, weft: 0.48 } as const
/** How high a thread is over the ground, and how far it goes down where another one crosses it. */
const HIGH = 0.22
const DOWN = 0.16
/** The corners and the middle of one visible piece of a thread: across it, and along it. The normals make it round. */
const POINTS = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]] as const

/** No thread from a mill is even: each one has its own width, and lies a little beside its place. */
const threadOf = (thread: number, seed: number) => ({ half: 0.41 + hash(thread, 7, seed) * 0.13, aside: (hash(thread, 11, seed) - 0.5) * 0.2, tone: hash(thread, 3, seed) })

/**
 * The cloth of a loudspeaker: a fine plain weave of uneven threads, dark ones upright, and pale and golden ones across. Each thread goes over one thread
 * and under the next one. Only the pieces on the upper side are there. The lower left corner is the origin, and the ground is at z = 0.
 */
export function weave(columns: number, rows: number): BufferGeometry {
  const [positions, normals, uvs, shades, indices]: [number[], number[], number[], number[], number[]] = [[], [], [], [], []]
  for (let x = 0; x < columns; x++) {
    for (let y = 0; y < rows; y++) {
      const isWarp = (x + y) % 2 === 0
      const [wide, long] = isWarp ? [THREAD.warp, THREAD.weft] : [THREAD.weft, THREAD.warp]
      const { half, aside, tone } = isWarp ? threadOf(x, 61) : threadOf(y, 67)
      // Some threads across have a golden one in them.
      const color = isWarp ? 0.62 + tone * 0.3 : tone > 0.82 ? 1.9 : 1.05 + tone * 0.45
      // Wool has thick and thin places along the thread.
      const place = hash(x, y, 71)
      const [shade, width] = [color * (0.84 + place * 0.32), wide * (half + (place - 0.5) * 0.08)]
      const start = positions.length / 3
      for (const [side, way] of POINTS) {
        const isMiddle = side === 0
        const [a, b] = [side * width + aside * wide, way * long * 0.6]
        const [slopeA, slopeB] = [side * 0.9, way * 0.55]
        const size = Math.hypot(slopeA, slopeB, 1)
        const [middleX, middleY] = [(x + 0.5) * THREAD.warp, (y + 0.5) * THREAD.weft]
        positions.push(middleX + (isWarp ? a : b), middleY + (isWarp ? b : a), isMiddle ? HIGH : HIGH - DOWN)
        normals.push((isWarp ? slopeA : slopeB) / size, (isWarp ? slopeB : slopeA) / size, 1 / size)
        uvs.push(0, 0)
        // It is darker where it goes under the next thread.
        shades.push(shade * (isMiddle ? 1.12 : 0.55))
      }
      for (let edge = 0; edge < 4; edge++) {
        const [from, to] = [start + edge, start + ((edge + 1) % 4)]
        if (isWarp) indices.push(start + 4, from, to)
        else indices.push(start + 4, to, from)
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setAttribute('shade', new BufferAttribute(new Float32Array(shades), 1))
  geometry.setIndex(indices)
  return geometry
}
