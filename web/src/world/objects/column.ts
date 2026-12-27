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
/** The hollows of the side to the room, as distances from the wall. */
const SIDE_FLUTES = Array.from({ length: 9 }, (_, index) => ({ at: 169 - index * 17, half: 6.2, deep: 4.4 }))
/**
 * How much darker the bottom of a hollow is. A reader sees the hollows of the side flat, with only one wall of each. By night no lamp gives them a
 * shadow there, so their own shade is stronger and begins at the edge.
 */
const shadeOf = (deep: number, isSide: boolean) => isSide ? 1 - 0.74 * deep : 1 - 0.5 * deep ** 2
/** Above the base, the shaft is smooth. Then each hollow starts with a round end, so high as the half of its width. */
const FLUTE_FOOT = { y: 124, rise: 6 }
const EDGE = 5

/** Points on a part of an oval. The angles are in degrees, and 0 is the way out of the column. */
const arc = ([outMiddle, yMiddle]: Point, [out, high]: Point, from: number, to: number, parts: number): Point[] =>
  Array.from({ length: parts + 1 }, (_, part) => {
    const angle = ((from + ((to - from) * part) / parts) * Math.PI) / 180
    return [outMiddle + out * Math.cos(angle), yMiddle + high * Math.sin(angle)]
  })

/**
 * The base from the floor to the shaft: a square plinth, a large round, a hollow, a small round, and a soft end. Between two of them is a flat step with sharp
 * edges, as from the plane of a joiner: it gives each molding its own line of light and of shadow. The points are the way out of the shaft and the height.
 */
export const BASE: readonly Point[] = [
  [9.2, 0], [9.2, 42.6], [8.6, 43.8], [5.4, 44], [5.4, 46.8],
  ...arc([2.2, 53.8], [7, 7], -62, 62, 12),
  [4.4, 60.4], [4.4, 63],
  ...arc([6, 69.2], [-5, 6.2], -70, 70, 10),
  [5, 75.2], [5, 77.6],
  ...arc([1.6, 81.6], [4.6, 4.4], -62, 62, 10),
  [2.8, 85.8], [2.8, 88.4],
  ...arc([2.6, 97.4], [-2.6, -8.6], 90, 0, 6),
  [-1, 97.6],
]

/** Two facets with a smaller angle than this look like one curve. It is a cosine. */
const SOFT = 0.6

/** One line of a piece that is pulled from one end to the other one. */
interface Row {
  from: Vector3
  to: Vector3
  normal: Vector3
  shade: number
  /** At its other end, when the light is different there. */
  end?: { normal: Vector3; shade: number }
  /** The place of `from` along the grain. */
  start?: number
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
    for (const [{ from, to, normal, shade, end = { normal, shade }, start: first = 0 }, v] of [[one, across], [two, next]] as const) {
      for (const [point, u, light] of [[from, first, { normal, shade }], [to, first + from.distanceTo(to), end]] as const) {
        positions.push(...point.toArray())
        normals.push(...light.normal.toArray())
        uvs.push(u / (GRAIN_TILE.length * 0.1), v / (GRAIN_TILE.width * 0.2))
        shades.push(light.shade)
      }
    }
    across = next
    // The column at the left is a mirror picture, so its triangles go around the other way. The two diagonals also know the
    // direction where a hollow starts with one point.
    const face = two.to.clone().sub(one.from).cross(two.from.clone().sub(one.to))
    indices.push(...(face.dot(one.normal) > 0 ? [0, 1, 3, 0, 3, 2] : [0, 3, 1, 0, 2, 3]).map((each) => start + each))
  }
  const geometry = new BufferGeometry()
  for (const [name, list, size] of [['position', positions, 3], ['normal', normals, 3], ['uv', uvs, 2], ['shade', shades, 1]] as const) geometry.setAttribute(name, new BufferAttribute(new Float32Array(list), size))
  geometry.setIndex(indices)
  return geometry
}

/**
 * The outline of a half of the shaft, seen from above: from the middle of the front around the edge to the wall, as the way from the middle and from the wall.
 *
 * @param open how wide and deep the hollows are at this height, from 0 to 1
 */
export function shaftOutline(open = 1): { points: Point[]; deep: number[] } {
  const points: Point[] = []
  const deep: number[] = []
  const add = (x: number, z: number, hollow = 0) => {
    points.push([x, z])
    deep.push(hollow)
  }
  /** A hollow is a part of a circle, so its bottom is round and its edges are sharp. */
  const hollow = (share: number, most: number) => open * most * Math.sqrt(Math.max(0, 1 - share * share))
  for (let flute = 0; flute < FLUTE.count; flute++) {
    for (let part = flute === 0 ? 0 : -FLUTE.parts; part <= FLUTE.parts; part++) {
      const share = Math.sin((part / FLUTE.parts) * (Math.PI / 2))
      const down = hollow(share, FLUTE.deep)
      add(Math.max(JOINT, flute * FLUTE.step + share * FLUTE.half * open), COLUMN_DEPTH - down, down / FLUTE.deep)
    }
  }
  for (let step = 0; step <= 6; step++) {
    const angle = (step / 6) * (Math.PI / 2)
    add(HALF - EDGE + Math.sin(angle) * EDGE, COLUMN_DEPTH - EDGE + Math.cos(angle) * EDGE)
  }
  for (const { at, half, deep: most } of SIDE_FLUTES) {
    for (let part = 6; part >= -6; part--) {
      const share = Math.sin((part / 6) * (Math.PI / 2))
      const down = hollow(share, most)
      add(HALF - down, at + share * half * open, down / most)
    }
  }
  add(HALF, 0)
  return { points, deep }
}

/** The shaft from the base to the top: a smooth part, the round ends of the hollows, and the hollows. */
function shaftRows(at: (x: number, y: number, z: number) => Vector3, sign: number): (readonly [Row, Row])[][] {
  const turn = ([x, z]: Point) => new Vector3(-x * sign, 0, -z)
  const smooth: Point[] = shaftOutline().points.filter(([x, z], index, { length }) => index === 0 || index === length - 1 || (x > HALF - EDGE - 0.01 && z > COLUMN_DEPTH - EDGE - 0.01))
  smooth[0] = [JOINT, COLUMN_DEPTH]
  const low = 90
  const foot = rowsOf(smooth, ([x, z]) => [at(x, low, z), at(x, FLUTE_FOOT.y, z)], turn)
  const levels = [0, 0.05, 0.2, 0.48, 1, HEIGHT].map((step) => {
    const high = Math.min(1, step)
    const open = Math.sqrt(1 - (1 - high) ** 2)
    const y = step > 1 ? HEIGHT : FLUTE_FOOT.y + step * FLUTE_FOOT.rise
    const { points } = shaftOutline(open)
    const { points: seen, deep } = shaftOutline(Math.max(0.2, open))
    // The light doesn't reach the bottom of a hollow, and nobody dusts it.
    const rows = rowsOf(seen, ([x, z]) => [at(x, y, z), at(x, y, z)], turn, (index) => shadeOf((deep[index] ?? 0) * open, (seen[index]?.[1] ?? 0) < COLUMN_DEPTH - EDGE))
    // The round end of a hollow looks up a little.
    const rise = high < 1 ? Math.min(1.6, (FLUTE.deep / FLUTE_FOOT.rise) * ((1 - high) / Math.max(0.25, open))) : 0
    return { y, rows: rows.map((pair, facet) => pair.map((row, side): Row => {
      const [x, z] = points[facet + side] ?? [0, 0]
      return { ...row, from: at(x, y, z), normal: row.normal.clone().setY(rise * Math.min(1, (deep[facet + side] ?? 0) / Math.max(0.2, open))).normalize() }
    }) as unknown as readonly [Row, Row]) }
  })
  return [foot, ...levels.slice(1).map(({ rows }, index) => {
    const below = levels[index]
    return rows.map((pair, facet) => pair.map((upper, side): Row => {
      const lower = below?.rows[facet]?.[side] ?? upper
      return { from: lower.from, to: upper.from, normal: lower.normal, shade: lower.shade, end: { normal: upper.normal, shade: upper.shade }, start: (below?.y ?? 0) - low }
    }) as unknown as readonly [Row, Row])
  })]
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

  for (const rows of shaftRows((x, y, z) => at(x, y, z), sign)) add(rows, 301)
  // The base goes around the corner in a miter: its front, and then its side.
  /** The more the outline turns in, the less light comes there, and the more dirt stays. */
  const dirt = (index: number) => {
    const [before, own, after] = [BASE[index - 1], BASE[index], BASE[index + 1]]
    if (!before || !own || !after) return 1
    const [x0, y0, x1, y1] = [own[0] - before[0], own[1] - before[1], after[0] - own[0], after[1] - own[1]]
    return 1 - Math.min(0.62, Math.max(0, Math.atan2(y0 * x1 - x0 * y1, x0 * x1 + y0 * y1)) * 0.7)
  }
  add(rowsOf(BASE, ([out, y]) => [at(JOINT, y, COLUMN_DEPTH + out), at(HALF + out, y, COLUMN_DEPTH + out)], ([out, up]) => new Vector3(0, up, out), dirt), 303, 1.04)
  add(rowsOf(BASE, ([out, y]) => [at(HALF + out, y, COLUMN_DEPTH + out), at(HALF + out, y, 0)], ([out, up]) => new Vector3(out * sign, up, 0), dirt), 303, 0.98)
  // The strip is a flat arch, and its edge is thin: nobody stumbles over it.
  const arch: Point[] = [[STRIP.half, -0.8], [STRIP.half, 0.7], [STRIP.half - 0.8, 1.3], [STRIP.half - 4, 2.3], [STRIP.half - 9, 3], [JOINT, 3.3]]
  const [near, far] = [COLUMN_DEPTH + 9.2, COLUMN_DEPTH + STRIP.front]
  add(rowsOf(arch, ([x, y]) => [at(x, y, far), at(x, y, near)], ([out, up]) => new Vector3(out * sign, up, 0)), 305, 1.1)
  return wood.build()
}
