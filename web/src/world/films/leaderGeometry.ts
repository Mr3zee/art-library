import { BufferAttribute, BufferGeometry, DynamicDrawUsage, ShapeUtils, Vector2 } from 'three'
import { HOLE, PITCH, PRINT_LENGTH, THICKNESS } from './film35.ts'
import { createStation, type LeaderWay } from './leaderPath.ts'

/** The pieces of film from the free end to the last turn on the reel, each with one hole at each edge. */
export const PIECES = 192
/** The film is a little round across its width, as real film is. Its light then goes along it as a line. */
const CUP = 0.016
/** The film keeps a little of its turn on the reel at its free end. */
const CURL = { length: 1.5, height: 0.05 }
const CORNER_POINTS = 4
const COLUMNS = 6
const TINT = { base: 1, emulsion: 0.7, edge: 1.7 }

/** A point of one piece of film. `u` is along the piece, `v` is across the film from its middle, and `side` is 1 on the face to the reader. */
interface Point { u: number; v: number; side: 1 | -1; normal: readonly [along: number, across: number, face: number]; tint: number }

/** One piece of film with its two holes: the face, the edges, the walls of the holes, and the back. */
function createPiece() {
  const points: Point[] = []
  const triangles: number[] = []
  const add = (point: Point) => points.push(point) - 1
  /** @param isSeen the triangle must look to the normal of its first point */
  const face = (...corners: [number, number, number]) => {
    const [a, b, c] = corners.map((index) => points[index]) as [Point, Point, Point]
    const place = ({ u, v, side }: Point) => [-u * PITCH, v, (side * THICKNESS) / 2] as const
    const [first, second, third] = [place(a), place(b), place(c)]
    const [p, q] = [second.map((value, index) => value - (first[index] ?? 0)), third.map((value, index) => value - (first[index] ?? 0))] as [number[], number[]]
    const cross = [0, 1, 2].map((axis) => (p[(axis + 1) % 3] ?? 0) * (q[(axis + 2) % 3] ?? 0) - (p[(axis + 2) % 3] ?? 0) * (q[(axis + 1) % 3] ?? 0))
    const looks = cross.reduce((sum, value, axis) => sum + value * (a.normal[axis] ?? 0), 0)
    triangles.push(...(looks > 0 ? corners : [corners[0], corners[2], corners[1]] as const))
  }
  const [long, high, round] = [HOLE.along / 2 / PITCH, HOLE.across / 2, HOLE.corner]
  const middle = 0.5 - HOLE.edge - high
  const inside = 0.5 - 2 * HOLE.edge - HOLE.across
  /** The outline of a hole, with the direction to its middle. */
  const outline = ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).flatMap(([right, up], corner) => Array.from({ length: CORNER_POINTS }, (_, index) => {
    const angle = ((corner + index / (CORNER_POINTS - 1)) * Math.PI) / 2
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    return { u: right * (long - round / PITCH) + (cos * round) / PITCH, v: up * (high - round) + sin * round, normal: [cos, -sin, 0] as const }
  }))
  for (const side of [1, -1] as const) {
    const normal = [0, 0, side] as const
    const tint = side > 0 ? TINT.base : TINT.emulsion
    for (const edge of [1, -1] as const) {
      const contour = [[0, inside], [1, inside], [1, 0.5], [0, 0.5]].map(([u = 0, v = 0]) => new Vector2(u, v))
      const hole = outline.map(({ u, v }) => new Vector2(0.5 + u, middle + v)).reverse()
      const indices = [...contour, ...hole].map(({ x, y }) => add({ u: x, v: y * edge, side, normal, tint }))
      for (const [a = 0, b = 0, c = 0] of ShapeUtils.triangulateShape(contour, [hole])) face(indices[a] ?? 0, indices[b] ?? 0, indices[c] ?? 0)
    }
    const columns = Array.from({ length: COLUMNS + 1 }, (_, index) => {
      const v = inside * ((2 * index) / COLUMNS - 1)
      return [add({ u: 0, v, side, normal, tint }), add({ u: 1, v, side, normal, tint })] as const
    })
    columns.slice(1).forEach(([a, b], index) => {
      const [c, d] = columns[index] ?? [0, 0]
      face(a, b, c)
      face(b, d, c)
    })
  }
  const wall = (from: Omit<Point, 'side' | 'tint'>, to: Omit<Point, 'side' | 'tint'>) => {
    const [a, b, c, d] = [[from, 1], [to, 1], [from, -1], [to, -1]].map(([point, side]) => add({ ...(point as Point), side: side as 1 | -1, tint: TINT.edge })) as [number, number, number, number]
    face(a, b, c)
    face(b, d, c)
  }
  for (const edge of [1, -1] as const) {
    outline.forEach((point, index) => {
      const place = ({ u, v, normal: [along, across] }: typeof point) => ({ u: 0.5 + u, v: (middle + v) * edge, normal: [along, across * edge, 0] as const })
      const next = outline[(index + 1) % outline.length]
      if (next) wall(place(point), place(next))
    })
    wall({ u: 0, v: 0.5 * edge, normal: [0, edge, 0] }, { u: 1, v: 0.5 * edge, normal: [0, edge, 0] })
  }
  return { points, triangles }
}

/**
 * The leader in the room. It is one closed ribbon with real holes. Its points change on each frame of its way, and its memory stays the same. The
 * picture and the holes stay on the film: the film goes along its way.
 */
export class LeaderGeometry extends BufferGeometry {
  private readonly piece = createPiece()
  /** The places along a piece that have a point. */
  private readonly rows = [...new Set(this.piece.points.map(({ u }) => u))]
  private readonly rowOf = this.piece.points.map(({ u }) => this.rows.indexOf(u))
  /** The film and its way at the last change of the geometry. */
  private laid = ''
  private readonly probe = createStation()
  private readonly stations = this.rows.map(createStation)

  constructor() {
    super()
    const { points, triangles } = this.piece
    const size = points.length
    const cap = PIECES * size
    const add = (name: string, itemSize: number, usage?: typeof DynamicDrawUsage) => {
      const attribute = new BufferAttribute(new Float32Array((cap + 4) * itemSize), itemSize)
      if (usage) attribute.setUsage(usage)
      this.setAttribute(name, attribute)
      return attribute
    }
    add('position', 3, DynamicDrawUsage)
    add('normal', 3, DynamicDrawUsage)
    const [uv, tint] = [add('uv', 2), add('tint', 1)]
    for (let piece = 0; piece < PIECES; piece++) {
      points.forEach((point, index) => {
        uv.setXY(piece * size + index, ((piece + point.u) * PITCH) / PRINT_LENGTH, 0.5 - point.v)
        tint.setX(piece * size + index, point.tint)
      })
    }
    for (const index of [0, 1, 2, 3]) {
      uv.setXY(cap + index, 0, index % 2)
      tint.setX(cap + index, TINT.edge)
    }
    // The cut at the free end comes first, and then the pieces from there to the reel.
    this.setIndex([cap, cap + 2, cap + 1, cap + 1, cap + 2, cap + 3, ...Array.from({ length: PIECES }, (_, piece) => triangles.map((index) => piece * size + index)).flat()])
  }

  /** @param out the length of the film that is off the reel, in the room */
  lay(way: LeaderWay, out: number) {
    const { piece: { points, triangles }, rows, rowOf, stations } = this
    // The other motions of the open can move no film, and then the graphics card gets nothing.
    const [from, to] = [way.at(-way.before, this.probe).middle.toArray(), way.at(way.length, this.probe).middle.toArray()]
    const place = [out, way.width, way.length, ...from, ...to].join()
    if (place === this.laid) return
    this.laid = place
    const { position, normal } = this.attributes as Record<'position' | 'normal', BufferAttribute>
    const [places, normals] = [position.array, normal.array]
    const { width, before } = way
    const count = Math.min(PIECES, Math.ceil((out + before) / (PITCH * width)))
    // The free end is flat between the flange and the lip, and it gets its curl on its way down.
    const curl = CURL.height * Math.min(1, Math.max(0, out / way.length - 0.45) * 3)
    let at = 0
    const put = (row: number, v: number, side: number, along: number, across: number, face: number, fromHead: number) => {
      const station = stations[row]
      if (!station) return
      const { middle, along: a, across: w, face: f } = station
      const rest = Math.max(0, 1 - fromHead / CURL.length)
      const over = ((side * THICKNESS) / 2 + curl * rest * rest + CUP * (4 * v * v - 1)) * width
      const wide = Math.max(v, station.low) * width
      // The turn of the normal in the curl and across the round film.
      const [turnAlong, turnAcross] = [(face * -2 * curl * rest) / CURL.length, face * -8 * CUP * v]
      const [x, y] = [along + turnAlong, across + turnAcross]
      const size = 1 / Math.hypot(x, y, face)
      for (const [index, axis] of (['x', 'y', 'z'] as const).entries()) {
        places[at + index] = middle[axis] + w[axis] * wide + f[axis] * over
        normals[at + index] = (a[axis] * x + w[axis] * y + f[axis] * face) * size
      }
      at += 3
    }
    for (let piece = 0; piece < count; piece++) {
      rows.forEach((u, row) => {
        const station = stations[row]
        if (station) way.at(out - (piece + u) * PITCH * width, station)
      })
      for (const [index, { u, v, side, normal: [along, across, face] }] of points.entries()) put(rowOf[index] ?? 0, v, side, along, across, face, (piece + u) * PITCH)
    }
    const first = stations[rows.indexOf(0)]
    if (first) way.at(out, first)
    at = PIECES * points.length * 3
    for (const side of [1, -1]) for (const v of [-0.5, 0.5]) put(rows.indexOf(0), v, side, 1, 0, 0, 0)
    position.needsUpdate = normal.needsUpdate = true
    this.setDrawRange(0, 6 + count * triangles.length)
  }
}
