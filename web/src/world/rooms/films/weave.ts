import { BufferAttribute, BufferGeometry } from 'three'
import { hash } from '../../../design/noise.ts'

/** The distance from one thread to the next one, in millimeters: the upright threads, and the ones that go across. */
export const THREAD = { warp: 1.12, weft: 0.96 } as const
/** How high a thread is over the ground, and how far it goes down where another one crosses it. */
const HIGH = 0.42
const DOWN = 0.3
/** The points of one visible piece of a thread: across it, and along it. */
const ACROSS = 4
const ALONG = 3

/**
 * The cloth of a loudspeaker: a plain weave of straight threads, dark ones upright, and pale and golden ones across. Each thread goes over one thread and
 * under the next one. Only the pieces on the upper side are there. The lower left corner is the origin, and the ground is at z = 0.
 *
 * @param column the first thread. With it, the weave goes on behind the bar between two openings
 */
export function weave(columns: number, rows: number, column = 0): BufferGeometry {
  const [positions, normals, uvs, shades, indices]: [number[], number[], number[], number[], number[]] = [[], [], [], [], []]
  for (let x = 0; x < columns; x++) {
    for (let y = 0; y < rows; y++) {
      const isWarp = (x + column + y) % 2 === 0
      const [wide, long] = isWarp ? [THREAD.warp, THREAD.weft] : [THREAD.weft, THREAD.warp]
      const thread = isWarp ? x + column : y
      // Every fifth thread across is a golden one. A thread from wool has thick and thin places.
      const tone = isWarp ? 0.5 + hash(thread, 3, 61) * 0.22 : thread % 5 === 2 ? 2.5 : 1.15 + hash(thread, 5, 61) * 0.4
      const shade = tone * (0.86 + hash(x + column, y, 67) * 0.28)
      const half = (wide * (0.47 + hash(y, x + column, 71) * 0.05))
      const start = positions.length / 3
      for (let along = 0; along < ALONG; along++) {
        const way = (along / (ALONG - 1)) * 2 - 1
        for (let across = 0; across < ACROSS; across++) {
          const side = (across / (ACROSS - 1)) * 2 - 1
          const round = Math.sqrt(1 - (side * 0.92) ** 2)
          const [a, b, z] = [side * half, way * long * 0.66, HIGH * round - DOWN * way * way]
          // The light of a round thread that bends down at both ends.
          const [slopeA, slopeB] = [side * 1.5, way * 0.75]
          const size = Math.hypot(slopeA, slopeB, 1)
          const [middleX, middleY] = [(x + 0.5) * THREAD.warp, (y + 0.5) * THREAD.weft]
          positions.push(middleX + (isWarp ? a : b), middleY + (isWarp ? b : a), z)
          normals.push((isWarp ? slopeA : slopeB) / size, (isWarp ? slopeB : slopeA) / size, 1 / size)
          uvs.push(0, 0)
          // It is darker where it goes under the next thread.
          shades.push(shade * (1 - 0.45 * way * way) * (1 - 0.25 * side * side))
        }
      }
      for (let along = 0; along < ALONG - 1; along++) {
        for (let across = 0; across < ACROSS - 1; across++) {
          const [low, high] = [start + along * ACROSS + across, start + (along + 1) * ACROSS + across]
          if (isWarp) indices.push(low, low + 1, high + 1, low, high + 1, high)
          else indices.push(low, high + 1, low + 1, low, high, high + 1)
        }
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
