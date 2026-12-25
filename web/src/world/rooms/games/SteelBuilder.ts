import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2, Vector3 } from 'three'

/** A point where the flat face of a sheet ends. The sheet goes on in the direction `out` and folds back. */
interface EdgePoint {
  x: number
  y: number
  outX: number
  outY: number
}

/** One edge of a sheet: its outline, or a hole in it. */
export interface Edge {
  /** Against the clock for an outline, and with the clock for a hole. */
  points: readonly EdgePoint[]
  /** The outer radius of the fold. */
  radius: number
  /** How far the folded part goes back from the face. */
  depth: number
  /** The light that comes to the folded part: at the fold, and at its end. */
  light: readonly [start: number, end: number]
  /** The thickness of the sheet, where the reader sees its cut edge. */
  sheet?: number
}

export interface Rect {
  left: number
  right: number
  bottom: number
  top: number
}

type EdgeForm = Omit<Edge, 'points'> & {
  /** The radius of the corners, as the reader sees them from the front. */
  corner: number
}

/** The place and the direction of a sheet. The face looks along `normal`, and `right`, `up`, and `normal` have the order of X, Y, and Z. */
export interface Plane {
  origin: Vector3
  right: Vector3
  up: Vector3
  normal: Vector3
}

export const facingReader = (x: number, y: number, z: number): Plane => ({ origin: new Vector3(x, y, z), right: new Vector3(1, 0, 0), up: new Vector3(0, 1, 0), normal: new Vector3(0, 0, 1) })
export const facingUp = (x: number, y: number, z: number): Plane => ({ origin: new Vector3(x, y, z), right: new Vector3(1, 0, 0), up: new Vector3(0, 0, -1), normal: new Vector3(0, 1, 0) })

/** The flat parts of a fold. The normals are the ones of a real curve, so the light sees no parts. */
const FOLD_STEPS = 6
/** A cut edge is much smaller than a fold. It needs fewer parts. */
const CUT_MM = 1
const CUT_STEPS = 2
const CORNER_STEPS = 5
/** A corner that is larger than this is a part of a circle that the reader sees. */
const LARGE_MM = 3
const CIRCLE_STEPS = 18
/** An even number, so one row is at the lowest point of the round edge. */
const HEM_STEPS = 6
/** The inner side of a sheet is visible so far behind its cut edge. */
const INSIDE_MM = 4
/** Two points of an outline that are nearer than this are one point. */
const SAME = 1e-6

/** The corners of a rectangle in the order against the clock, from the upper right one. */
const CORNERS = [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const

function around({ left, right, bottom, top }: Rect, inset: number, radius: number, put: (centerX: number, centerY: number, x: number, y: number) => EdgePoint): EdgePoint[] {
  const steps = inset > LARGE_MM ? CIRCLE_STEPS : radius < CUT_MM ? CUT_STEPS : CORNER_STEPS
  return CORNERS.flatMap(([sideX, sideY], corner) =>
    Array.from({ length: steps + 1 }, (_, step) => {
      const angle = ((corner + step / steps) * Math.PI) / 2
      return put(sideX > 0 ? right - inset : left + inset, sideY > 0 ? top - inset : bottom + inset, Math.cos(angle), Math.sin(angle))
    }),
  )
}

/** The outer edge of a sheet. The rectangle is the outer size with the folds. */
export function outlineOf(rect: Rect, { corner, ...form }: EdgeForm): Edge {
  const round = Math.max(corner, form.radius)
  return { ...form, points: around(rect, round, form.radius, (x, y, outX, outY) => ({ x: x + outX * (round - form.radius), y: y + outY * (round - form.radius), outX, outY })) }
}

/** A hole in a sheet. The rectangle is the free space between the folds. */
export function holeOf(rect: Rect, { corner, ...form }: EdgeForm): Edge {
  const reach = corner + form.radius
  return { ...form, points: around(rect, corner, form.radius, (x, y, awayX, awayY) => ({ x: x + awayX * reach, y: y + awayY * reach, outX: -awayX, outY: -awayY })).reverse() }
}

/** The vertices of one sheet in the geometry, for the collision check. */
export interface SheetPart {
  start: number
  end: number
}

/**
 * Builds things of thin folded sheet steel as one geometry. A sheet has a flat face with holes, and a round fold at each edge. `tint` is the part of
 * the light that comes to a point: it is low in the gaps and behind the sheet.
 */
export class SteelBuilder {
  private readonly positions: number[] = []
  private readonly normals: number[] = []
  private readonly uvs: number[] = []
  private readonly tints: number[] = []
  private readonly indices: number[] = []
  private readonly parts: SheetPart[] = []

  get count(): number {
    return this.positions.length / 3
  }

  /** @param point on the plane, and the distance from it */
  private put({ origin, right, up, normal }: Plane, point: readonly [number, number, number], direction: readonly [number, number, number], light: number): number {
    const place = (from: Vector3, [x, y, z]: readonly [number, number, number]) => from.clone().addScaledVector(right, x).addScaledVector(up, y).addScaledVector(normal, z)
    this.positions.push(...place(origin, point))
    this.normals.push(...place(new Vector3(), direction).normalize())
    this.uvs.push(point[0] / 1000, point[1] / 1000)
    this.tints.push(light)
    return this.count - 1
  }

  /** Connects rows of points that have the same length. The front is at the left side of the way from one row to the next one, seen along a row. */
  private connect(rows: readonly (readonly number[])[], isClosed: boolean) {
    rows.slice(1).forEach((next, index) => {
      const row = rows[index] ?? []
      const count = isClosed ? row.length : row.length - 1
      for (let at = 0; at < count; at++) {
        const after = (at + 1) % row.length
        const [a = 0, b = 0, c = 0, d = 0] = [row[at], next[at], next[after], row[after]]
        this.indices.push(a, b, c, a, c, d)
      }
    })
  }

  /** The points of one edge, from the face around the fold to its end. */
  private fold(plane: Plane, { points, radius, depth, light: [start, end], sheet }: Edge) {
    const rows: number[][] = []
    const add = (out: number, back: number, outward: number, forward: number, light: number) => {
      rows.push(points.map(({ x, y, outX, outY }) => this.put(plane, [x + outX * out, y + outY * out, -back], [outX * outward, outY * outward, forward], light)))
    }
    const isCut = radius < CUT_MM
    const steps = isCut ? CUT_STEPS : FOLD_STEPS
    for (let step = 0; step <= steps; step++) {
      const angle = (step / steps) * (Math.PI / 2)
      add(radius * Math.sin(angle), radius * (1 - Math.cos(angle)), Math.sin(angle), Math.cos(angle), 1 + (start - 1) * (step / steps) ** 2)
    }
    const straight = depth - (sheet ?? 0) / 2
    // The light gets weaker fast behind the face.
    for (const share of isCut ? [1] : [0.12, 0.3, 0.6, 1]) add(radius, radius + (straight - radius) * share, 1, 0, start + (end - start) * share ** 0.5)
    if (sheet) {
      for (let step = 1; step <= HEM_STEPS; step++) {
        const angle = (step / HEM_STEPS) * Math.PI
        add(radius - (sheet / 2) * (1 - Math.cos(angle)), straight + (sheet / 2) * Math.sin(angle), Math.cos(angle), -Math.sin(angle), end)
      }
      add(radius - sheet, straight, -1, 0, end * 0.5)
      add(radius - sheet, Math.max(radius, straight - INSIDE_MM), -1, 0, end * 0.15)
    }
    this.connect(rows, true)
  }

  /** A folded sheet. @param edges the outline, and then the holes */
  sheet(plane: Plane, [outline, ...holes]: readonly [Edge, ...Edge[]]): this {
    const start = this.count
    const flat = ({ points }: Edge) => points.filter(({ x, y }, index) => {
      const before = points.at(index - 1)
      return !before || Math.hypot(x - before.x, y - before.y) > SAME
    }).map(({ x, y }) => new Vector2(x, y))
    const [border, inner] = [flat(outline), holes.map(flat)]
    const all = [border, ...inner].flat()
    const first = this.count
    for (const { x, y } of all) this.put(plane, [x, y, 0], [0, 0, 1], 1)
    for (const [a = 0, b = 0, c = 0] of ShapeUtils.triangulateShape(border, inner)) {
      const [one, two, three] = [all[a], all[b], all[c]]
      if (!one || !two || !three) continue
      const turn = (two.x - one.x) * (three.y - one.y) - (two.y - one.y) * (three.x - one.x)
      this.indices.push(first + a, first + (turn > 0 ? b : c), first + (turn > 0 ? c : b))
    }
    for (const edge of [outline, ...holes]) this.fold(plane, edge)
    this.parts.push({ start, end: this.count })
    return this
  }

  /**
   * A curved skin, as a net of points. It is a part of the sheet before it.
   *
   * @param at the place, the normal, and the light at a point of the net. The rows go down, and the columns go to the right
   */
  skin(plane: Plane, columns: number, rows: number, at: (column: number, row: number) => { place: readonly [number, number, number]; normal: readonly [number, number, number]; light: number }): this {
    const net = Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_, column) => {
      const { place, normal, light } = at(column, row)
      return this.put(plane, place, normal, light)
    }))
    this.connect(net, false)
    const part = this.parts.at(-1)
    if (part) part.end = this.count
    return this
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3))
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3))
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uvs), 2))
    geometry.setAttribute('tint', new BufferAttribute(new Float32Array(this.tints), 1))
    geometry.setIndex(this.indices)
    geometry.userData['parts'] = this.parts
    return geometry
  }
}
