import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three'
import type { Room } from '../room.ts'
import { COLUMN_MM, type Side } from '../ways.ts'
import { WALL_Z } from './parts.ts'
import { GRAIN_TILE, SolidBuilder } from './SolidBuilder.ts'

const HALF = COLUMN_MM / 2
/** How far the column comes out of the wall. */
export const COLUMN_DEPTH = 190
/** It goes on above a very high window. */
const HEIGHT = 2600
/** The strip on the floor where the boards of two rooms meet. */
const STRIP = { half: 17, front: 1700 }
/** The two halves don't touch, so the joint between two woods is a fine dark line. It is at the bottom of the middle flute. */
const JOINT = 0.4

type Point = readonly [number, number]

/** The hollows of the front, from the middle of the column to its edge. The first one is a half: the other half is in the next room. */
const FLUTE = { step: 16, half: 5.8, deep: 4.4, count: 4, parts: 8 }
/** The two hollows of the side, as distances from the wall. They make a flat field between them. */
const SIDE_GROOVES = [{ at: 168, half: 3.4, deep: 2.6 }, { at: 34, half: 3.4, deep: 2.6 }] as const
const EDGE = 5

/**
 * The base from the floor to the shaft: a square plinth, a round, a hollow, and a smaller round. The points are the way out of the shaft and the
 * height.
 */
export const BASE: readonly Point[] = [
  [8.4, 0], [8.4, 45.4], [8, 46.6], [6.8, 47.4], [6.8, 49.6],
  [8.4, 51.4], [9.2, 54], [9.4, 56.6], [9, 59.4], [7.6, 62], [6, 63.4],
  [5.8, 65.4], [4.6, 66.4], [3.4, 69], [2.9, 72.4], [3.2, 75.6], [4.2, 78], [4.2, 80],
  [5.6, 81.4], [6.2, 84], [5.6, 86.6], [4.2, 88], [2.8, 88.4], [2.8, 90.4],
  [1.4, 92.6], [0.5, 96.4], [0, 101], [-1, 101.2],
]

/** Two facets with a smaller angle than this look like one curve. It is a cosine. */
const SOFT = 0.6

/** One line of a piece that is pulled from one end to the other one. */
interface Row {
  from: Vector3
  to: Vector3
  normal: Vector3
  shade: number
}

/** The lines of a pulled outline. A sharp corner has two of them, with a different light on each side. */
function rowsOf(outline: readonly Point[], place: (point: Point) => readonly [Vector3, Vector3], turn: (out: Point) => Vector3, shade: (index: number) => number = () => 1): (readonly [Row, Row])[] {
  const facets = outline.slice(1).map(([x, y], index): Point => {
    const [x0, y0] = outline[index] ?? [0, 0]
    const length = Math.hypot(x - x0, y - y0) || 1
    return [(y - y0) / length, -(x - x0) / length]
  })
  const mean = (own: Point, other: Point | undefined): Point => {
    if (!other || own[0] * other[0] + own[1] * other[1] < SOFT) return own
    const [x, y] = [own[0] + other[0], own[1] + other[1]]
    const length = Math.hypot(x, y) || 1
    return [x / length, y / length]
  }
  return facets.map((facet, index) => {
    const row = (at: number, out: Point): Row => {
      const [from, to] = place(outline[at] ?? [0, 0])
      return { from, to, normal: turn(out), shade: shade(at) }
    }
    return [row(index, mean(facet, facets[index - 1])), row(index + 1, mean(facet, facets[index + 1]))]
  })
}

function pulled(rows: readonly (readonly [Row, Row])[]): BufferGeometry {
  const [positions, normals, uvs, shades, indices]: number[][] = [[], [], [], [], []]
  if (!positions || !normals || !uvs || !shades || !indices) throw new Error('A piece has five lists.')
  let across = 0
  for (const [one, two] of rows) {
    const start = positions.length / 3
    const next = across + one.from.distanceTo(two.from)
    for (const [{ from, to, normal, shade }, v] of [[one, across], [two, next]] as const) {
      for (const [point, u] of [[from, 0], [to, from.distanceTo(to)]] as const) {
        positions.push(...point.toArray())
        normals.push(...normal.toArray())
        uvs.push(u / (GRAIN_TILE.length * 0.1), v / (GRAIN_TILE.width * 0.2))
        shades.push(shade)
      }
    }
    across = next
    // The column at the left is a mirror picture, so its triangles go around the other way.
    const face = one.to.clone().sub(one.from).cross(two.from.clone().sub(one.from))
    indices.push(...(face.dot(one.normal) > 0 ? [0, 1, 3, 0, 3, 2] : [0, 3, 1, 0, 2, 3]).map((each) => start + each))
  }
  const geometry = new BufferGeometry()
  for (const [name, list, size] of [['position', positions, 3], ['normal', normals, 3], ['uv', uvs, 2], ['shade', shades, 1]] as const) geometry.setAttribute(name, new BufferAttribute(new Float32Array(list), size))
  geometry.setIndex(indices)
  return geometry
}

/** The outline of a half of the shaft, seen from above: from the middle of the front around the edge to the wall, as the way from the middle and from the wall. */
export function shaftOutline(): { points: Point[]; deep: number[] } {
  const points: Point[] = []
  const deep: number[] = []
  const add = (x: number, z: number, hollow = 0) => {
    points.push([x, z])
    deep.push(hollow)
  }
  /** A hollow is a part of a circle, so its bottom is round and its edges are sharp. */
  const hollow = (share: number, most: number) => most * Math.sqrt(Math.max(0, 1 - share * share))
  for (let flute = 0; flute < FLUTE.count; flute++) {
    for (let part = flute === 0 ? 0 : -FLUTE.parts; part <= FLUTE.parts; part++) {
      const share = Math.sin((part / FLUTE.parts) * (Math.PI / 2))
      const down = hollow(share, FLUTE.deep)
      add(Math.max(JOINT, flute * FLUTE.step + share * FLUTE.half), COLUMN_DEPTH - down, down / FLUTE.deep)
    }
  }
  for (let step = 0; step <= 6; step++) {
    const angle = (step / 6) * (Math.PI / 2)
    add(HALF - EDGE + Math.sin(angle) * EDGE, COLUMN_DEPTH - EDGE + Math.cos(angle) * EDGE)
  }
  for (const { at, half, deep: most } of SIDE_GROOVES) {
    for (let part = 6; part >= -6; part--) {
      const share = Math.sin((part / 6) * (Math.PI / 2))
      const down = hollow(share, most)
      add(HALF - down, at + share * half, down / most)
    }
  }
  add(HALF, 0)
  return { points, deep }
}

/**
 * The half of the column that this room owns, from the wall to the reader, and its half of the strip on the floor: a shaft with hollows, on a base from
 * the lathe of a joiner. The other half belongs to the next room and has the wood of that room.
 */
export function buildHalfColumn({ ends, floor }: Room, side: Side): BufferGeometry {
  const wood = new SolidBuilder()
  const middle = ends[side]
  // The room is at the left of its right column.
  const sign = side === 'right' ? -1 : 1
  const seed = side === 'right' ? 0 : 7
  const at = (x: number, y: number, z: number) => new Vector3(middle + sign * x, floor + y, WALL_Z + z)
  const add = (rows: readonly (readonly [Row, Row])[], own: number, tint = 1) => { wood.add(pulled(rows), new Matrix4(), tint, own + seed) }

  const shaft = shaftOutline()
  // The light doesn't reach the bottom of a hollow, and nobody dusts it.
  add(rowsOf(shaft.points, ([x, z]) => [at(x, 88, z), at(x, HEIGHT, z)], ([x, z]) => new Vector3(-x * sign, 0, -z), (index) => 1 - 0.5 * (shaft.deep[index] ?? 0) ** 2), 301)
  // The base goes around the corner in a miter: its front, and then its side.
  const dirt = (index: number) => {
    const [before, own, after] = [BASE[index - 1], BASE[index], BASE[index + 1]]
    return before && own && after && own[0] < before[0] && own[0] <= after[0] ? 0.6 : 1
  }
  add(rowsOf(BASE, ([out, y]) => [at(JOINT, y, COLUMN_DEPTH + out), at(HALF + out, y, COLUMN_DEPTH + out)], ([out, up]) => new Vector3(0, up, out), dirt), 303, 1.04)
  add(rowsOf(BASE, ([out, y]) => [at(HALF + out, y, COLUMN_DEPTH + out), at(HALF + out, y, 0)], ([out, up]) => new Vector3(out * sign, up, 0), dirt), 303, 0.98)
  // The strip is a flat arch, and its edge is thin: nobody stumbles over it.
  const arch: Point[] = [[STRIP.half, -0.8], [STRIP.half, 0.7], [STRIP.half - 0.8, 1.3], [STRIP.half - 4, 2.3], [STRIP.half - 9, 3], [JOINT, 3.3]]
  const [near, far] = [COLUMN_DEPTH + 8.4, COLUMN_DEPTH + STRIP.front]
  add(rowsOf(arch, ([x, y]) => [at(x, y, far), at(x, y, near)], ([out, up]) => new Vector3(out * sign, up, 0)), 305, 1.1)
  return wood.build()
}
