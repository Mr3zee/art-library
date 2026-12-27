import { BufferAttribute, BufferGeometry } from 'three'
import { hash } from '../../design/noise.ts'
import { GRAIN_TILE } from './SolidBuilder.ts'

interface Sheet {
  left: number
  right: number
  z: number
  /** The heights from the bottom to the top, each with its brightness: a board that stands before the wall keeps the light away beside its edge. */
  rows: readonly (readonly [y: number, shade: number])[]
  /** The seed for `SolidBuilder.add`. */
  seed: number
  /** The point of the wall where the picture of the material starts. */
  from?: { x: number; y: number }
}

/** The flat front of a wall. */
export function wallSheet({ left, right, z, rows, seed, from = { x: left, y: rows[0]?.[0] ?? 0 } }: Sheet): BufferGeometry {
  const points = rows.flatMap(([y, shade]) => [left, right].map((x) => ({ x, y, shade })))
  const geometry = new BufferGeometry()
  const add = (name: string, values: number[], size: number) => geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size))
  add('position', points.flatMap(({ x, y }) => [x, y, z]), 3)
  add('normal', points.flatMap(() => [0, 0, 1]), 3)
  // `SolidBuilder.add` multiplies the coordinates and moves them by the seed.
  add('uv', points.flatMap(({ x, y }) => [((x - from.x) / GRAIN_TILE.length - hash(seed, 2, 5)) / 0.1, ((y - from.y) / GRAIN_TILE.width - hash(seed, 3, 5)) / 0.2]), 2)
  add('shade', points.map(({ shade }) => shade), 1)
  geometry.setIndex(rows.slice(1).flatMap((_, row) => [0, 1, 3, 0, 3, 2].map((corner) => row * 2 + corner)))
  return geometry
}
