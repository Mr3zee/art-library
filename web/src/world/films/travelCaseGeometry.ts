import type { BufferGeometry } from 'three'
import { ShapeBuilder } from './canGeometry.ts'
import { CASE_PART } from './travelCaseShader.ts'
import { BUCKLE, bucklesOf, CORNER_MM, LEATHER, PANEL, SIDE_POSTER, STRAP } from './travelCaseForm.ts'

type Triple = readonly [number, number, number]
/** A point as a share of the size of the case and a distance in millimeters, for each axis. The third axis goes to the back. */
interface At { share: Triple; offset: Triple }

/** The nine points of a face with a round edge: the flat middle, and one row to each side. */
const at = (side: 0 | 1, inset: number): readonly [number, number] => [side, side === 0 ? inset : -inset]

class CaseBuilder {
  readonly shape = new ShapeBuilder()

  /** @param local two numbers for the shader: the place on a plate, or nothing */
  corner({ share, offset }: At, normal: Triple, part: number, local: readonly [number, number] = [0, 0]): number {
    // The depth of a point is a share that goes to the back, and its distance goes to the front.
    return this.shape.point(share, [offset[0], offset[1], -offset[2]], [normal[0], normal[1], -normal[2]], part, local)
  }

  /** Two triangles that look to the side of their normals. */
  quad(points: readonly At[], normals: readonly Triple[], part: number, locals: readonly (readonly [number, number])[] = []) {
    const [a = 0, b = 0, c = 0, d = 0] = points.map((point, index) => this.corner(point, normals[index] ?? [0, 0, 0], part, locals[index]))
    this.shape.face(a, b, c, a, c, d)
  }
}

const AXES = [0, 1, 2] as const

/** A block with straight faces. Only the wanted faces are there. @param low, high share and distance for each axis */
function addBlock(builder: CaseBuilder, low: At, high: At, part: number, sides: readonly (readonly [axis: 0 | 1 | 2, side: 0 | 1])[]) {
  for (const [axis, side] of sides) {
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3] as [0 | 1 | 2, 0 | 1 | 2]
    const normal: [number, number, number] = [0, 0, 0]
    normal[axis] = side === 1 ? 1 : -1
    const corners = ([[0, 0], [1, 0], [1, 1], [0, 1]] as const).map(([a, b]) => {
      const from = [low, low, low]
      from[axis] = side === 1 ? high : low
      from[u] = a === 1 ? high : low
      from[v] = b === 1 ? high : low
      const point: At = {
        share: AXES.map((each) => from[each]?.share[each] ?? 0) as unknown as Triple,
        offset: AXES.map((each) => from[each]?.offset[each] ?? 0) as unknown as Triple,
      }
      // The place on the plate, from 0 to 1. On the front, X goes to the right and Y goes up.
      const local = axis === 2 ? [a, b] : axis === 0 ? [b, a] : [b, a]
      return { point, local: [local[0] ?? 0, local[1] ?? 0] as const }
    })
    // The depth looks to the back, so the order of the corners is the other way around than in the room.
    const ordered = side === 1 ? [...corners].reverse() : corners
    builder.quad(ordered.map(({ point }) => point), ordered.map(() => normal), part, ordered.map(({ local }) => local))
  }
}

/** The leather: six faces, twelve round edges, and eight corners. */
function addLeather(builder: CaseBuilder) {
  const insets = [LEATHER.side, LEATHER.end, LEATHER.front] as const
  const { round } = LEATHER
  /** A point of the face across `axis`, at the end of its flat part. */
  const pointOn = (axis: 0 | 1 | 2, sides: readonly [0 | 1, 0 | 1, 0 | 1]): At => {
    const each = AXES.map((other) => at(sides[other], insets[other] + (other === axis ? 0 : round)))
    return { share: each.map(([share]) => share) as unknown as Triple, offset: each.map(([, offset]) => offset) as unknown as Triple }
  }
  const normalOf = (axis: 0 | 1 | 2, side: 0 | 1): Triple => AXES.map((each) => (each === axis ? (side === 1 ? 1 : -1) : 0)) as unknown as Triple
  const add = (points: { point: At; normal: Triple }[], out: Triple) => {
    const place = ({ share, offset }: At): [number, number, number] => AXES.map((each) => share[each] * 100 + offset[each]) as [number, number, number]
    const [a, b, c] = points.map(({ point }) => place(point))
    if (!a || !b || !c) return
    const [p, q] = [AXES.map((each) => b[each] - a[each]), AXES.map((each) => c[each] - a[each])] as [number[], number[]]
    const cross = [(p[1] ?? 0) * (q[2] ?? 0) - (p[2] ?? 0) * (q[1] ?? 0), (p[2] ?? 0) * (q[0] ?? 0) - (p[0] ?? 0) * (q[2] ?? 0), (p[0] ?? 0) * (q[1] ?? 0) - (p[1] ?? 0) * (q[0] ?? 0)]
    // The third axis is turned around in the room.
    const isOut = AXES.reduce<number>((sum, each) => sum + (cross[each] ?? 0) * out[each], 0) < 0
    const ordered = isOut ? points : [...points].reverse()
    const indices = ordered.map(({ point, normal }) => builder.corner(point, normal, CASE_PART.leather))
    const [first = 0, ...rest] = indices
    for (let index = 0; index + 1 < rest.length; index++) builder.shape.face(first, rest[index] ?? 0, rest[index + 1] ?? 0)
  }
  const both = [0, 1] as const
  const sidesOf = (values: Partial<Record<0 | 1 | 2, 0 | 1>>) => AXES.map((each) => values[each] ?? 0) as unknown as readonly [0 | 1, 0 | 1, 0 | 1]
  for (const axis of AXES) {
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3] as [0 | 1 | 2, 0 | 1 | 2]
    for (const side of both) {
      const normal = normalOf(axis, side)
      add(([[0, 0], [1, 0], [1, 1], [0, 1]] as const).map(([a, b]) => ({ point: pointOn(axis, sidesOf({ [axis]: side, [u]: a, [v]: b })), normal })), normal)
      // The round edge between this face and the next one, along the third axis.
      for (const other of both) {
        const [n, m] = [normalOf(axis, side), normalOf(u, other)]
        const ends = both.map((end) => sidesOf({ [axis]: side, [u]: other, [v]: end }))
        const [low, high] = ends as [readonly [0 | 1, 0 | 1, 0 | 1], readonly [0 | 1, 0 | 1, 0 | 1]]
        add([{ point: pointOn(axis, low), normal: n }, { point: pointOn(axis, high), normal: n }, { point: pointOn(u, high), normal: m }, { point: pointOn(u, low), normal: m }],
          AXES.map((each) => n[each] + m[each]) as unknown as Triple)
      }
    }
  }
  for (const x of both) for (const y of both) for (const z of both) {
    const sides = [x, y, z] as const
    const normals = AXES.map((axis) => normalOf(axis, sides[axis]))
    add(AXES.map((axis) => ({ point: pointOn(axis, sides), normal: normals[axis] ?? [0, 0, 0] })), AXES.map((each) => normals[each]?.[each] ?? 0) as unknown as Triple)
  }
}

/** One item on the board: the leather, eight corners of metal, the strap with its buckles, the panel, and the poster on the side. */
export function createTravelCase(isWide: boolean): BufferGeometry {
  const builder = new CaseBuilder()
  addLeather(builder)
  for (const x of [0, 1] as const) for (const y of [0, 1] as const) for (const z of [0, 1] as const) {
    const low: At = { share: [x, y, z], offset: [x * -CORNER_MM, y * -CORNER_MM, z * -CORNER_MM] }
    const high: At = { share: [x, y, z], offset: [(1 - x) * CORNER_MM, (1 - y) * CORNER_MM, (1 - z) * CORNER_MM] }
    addBlock(builder, low, high, CASE_PART.corner + (x + 2 * y) / 8, [[0, x], [1, y], [2, z]])
  }
  addBlock(builder, { share: [0, 0, 0], offset: [0.2, STRAP.from, STRAP.front] }, { share: [1, 0, 1], offset: [-0.2, STRAP.to, -STRAP.front] }, CASE_PART.strap, [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1]])
  const middle = (STRAP.from + STRAP.to) / 2
  for (const share of bucklesOf({ thickness: isWide ? Infinity : 0 })) {
    addBlock(
      builder,
      { share: [share, 0, 0], offset: [-BUCKLE.width / 2, middle - BUCKLE.height / 2, BUCKLE.front] },
      { share: [share, 0, 0], offset: [BUCKLE.width / 2, middle + BUCKLE.height / 2, LEATHER.front] },
      CASE_PART.buckle, [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0]],
    )
  }
  addBlock(builder, { share: [0, 0, 0], offset: [PANEL.side, PANEL.from, PANEL.front] }, { share: [1, 0, 0], offset: [-PANEL.side, PANEL.to, LEATHER.front] }, CASE_PART.panel, [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0]])
  const half = SIDE_POSTER.width / 2
  addBlock(builder, { share: [0, 0, 0.5], offset: [0, SIDE_POSTER.from, -half] }, { share: [1, 0, 0.5], offset: [-SIDE_POSTER.out, SIDE_POSTER.to, half] }, CASE_PART.poster, [[0, 1]])
  return builder.shape.build()
}
