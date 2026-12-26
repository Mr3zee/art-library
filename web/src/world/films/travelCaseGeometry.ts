import { Vector3, type BufferGeometry } from 'three'
import { ShapeBuilder } from './canGeometry.ts'
import { CASE_PART } from './travelCaseShader.ts'
import { BUCKLE, CASE_WALL_MM, CORNER_MM, FRONT_WALL_MM, LEATHER, PANEL, SIDE_POSTER, STRAP, TRAY } from './travelCaseForm.ts'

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
const BOTH = [0, 1] as const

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
      const pick = (name: keyof At) => from.map((end, each) => end[name][each]) as unknown as Triple
      const point: At = { share: pick('share'), offset: pick('offset') }
      // The place on the plate, from 0 to 1. On the front, X goes to the right and Y goes up.
      return { point, local: axis === 2 ? [a, b] as const : [b, a] as const }
    })
    // The depth looks to the back, so the order of the corners is the other way around than in the room.
    const ordered = side === 1 ? [...corners].reverse() : corners
    builder.quad(ordered.map(({ point }) => point), ordered.map(() => normal), part, ordered.map(({ local }) => local))
  }
}

/** The front plane and the back plane of a leather body: each one is a share of the depth and a distance to the back. The faces of an open side are missing. */
interface Ends { front: readonly [share: number, offset: number]; back: readonly [share: number, offset: number]; open?: 'front' | 'back' }
const WHOLE: Ends = { front: [0, LEATHER.front], back: [1, -LEATHER.end] }

/** The leather: six faces, twelve round edges, and eight corners. */
function addLeather(builder: CaseBuilder, ends: Ends = WHOLE) {
  const insets = [LEATHER.side, LEATHER.end] as const
  const { round } = LEATHER
  const plane = (axis: 0 | 1 | 2, side: 0 | 1, more: number): readonly [number, number] => {
    if (axis === 2) return side === 0 ? [ends.front[0], ends.front[1] + more] : [ends.back[0], ends.back[1] - more]
    return at(side, insets[axis] + more)
  }
  /** A point of the face across `axis`, at the end of its flat part. */
  const pointOn = (axis: 0 | 1 | 2, sides: readonly [0 | 1, 0 | 1, 0 | 1]): At => {
    const each = AXES.map((other) => plane(other, sides[other], other === axis ? 0 : round))
    return { share: each.map(([share]) => share) as unknown as Triple, offset: each.map(([, offset]) => offset) as unknown as Triple }
  }
  const normalOf = (axis: 0 | 1 | 2, side: 0 | 1): Triple => AXES.map((each) => (each === axis ? (side === 1 ? 1 : -1) : 0)) as unknown as Triple
  const add = (points: { point: At; normal: Triple }[], out: Triple) => {
    const [a, b, c] = points.map(({ point: { share, offset } }) => new Vector3(...share).multiplyScalar(100).add(new Vector3(...offset)))
    if (!a || !b || !c) return
    // The third axis is turned around in the room.
    const isOut = b.sub(a).cross(c.sub(a)).dot(new Vector3(...out)) < 0
    const ordered = isOut ? points : [...points].reverse()
    const indices = ordered.map(({ point, normal }) => builder.corner(point, normal, CASE_PART.leather))
    const [first = 0, ...rest] = indices
    for (let index = 0; index + 1 < rest.length; index++) builder.shape.face(first, rest[index] ?? 0, rest[index + 1] ?? 0)
  }
  const sidesOf = (values: Partial<Record<0 | 1 | 2, 0 | 1>>) => AXES.map((each) => values[each] ?? 0) as unknown as readonly [0 | 1, 0 | 1, 0 | 1]
  for (const axis of AXES) {
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3] as [0 | 1 | 2, 0 | 1 | 2]
    for (const side of BOTH) {
      const normal = normalOf(axis, side)
      if (!(axis === 2 && ends.open === (side === 0 ? 'front' : 'back'))) add(([[0, 0], [1, 0], [1, 1], [0, 1]] as const).map(([a, b]) => ({ point: pointOn(axis, sidesOf({ [axis]: side, [u]: a, [v]: b })), normal })), normal)
      // The round edge between this face and the next one, along the third axis.
      for (const other of BOTH) {
        const [n, m] = [normalOf(axis, side), normalOf(u, other)]
        const ends = BOTH.map((end) => sidesOf({ [axis]: side, [u]: other, [v]: end }))
        const [low, high] = ends as [readonly [0 | 1, 0 | 1, 0 | 1], readonly [0 | 1, 0 | 1, 0 | 1]]
        add([{ point: pointOn(axis, low), normal: n }, { point: pointOn(axis, high), normal: n }, { point: pointOn(u, high), normal: m }, { point: pointOn(u, low), normal: m }],
          AXES.map((each) => n[each] + m[each]) as unknown as Triple)
      }
    }
  }
  for (const x of BOTH) for (const y of BOTH) for (const z of BOTH) {
    const sides = [x, y, z] as const
    const normals = AXES.map((axis) => normalOf(axis, sides[axis]))
    add(AXES.map((axis) => ({ point: pointOn(axis, sides), normal: normals[axis] ?? [0, 0, 0] })), AXES.map((each) => normals[each]?.[each] ?? 0) as unknown as Triple)
  }
}

const STRAP_MIDDLE = (STRAP.from + STRAP.to) / 2

/** The plates of metal on four corners. @param side 0 for the corners at the front of the case, and 1 for the ones at its back @param from, depth their place from this end */
function addCorners(builder: CaseBuilder, side: 0 | 1, from = 0, depth: number = CORNER_MM) {
  for (const x of BOTH) for (const y of BOTH) {
    const [near, far] = side === 0 ? [from, from + depth] : [-depth, 0]
    const low: At = { share: [x, y, side], offset: [x * -CORNER_MM, y * -CORNER_MM, near] }
    const high: At = { share: [x, y, side], offset: [(1 - x) * CORNER_MM, (1 - y) * CORNER_MM, far] }
    addBlock(builder, low, high, CASE_PART.corner + (x + 2 * y) / 8, [[0, x], [1, y], [2, side]])
  }
}

type Plane = readonly [share: number, offset: number]

/** One plate of the strap. */
function addStrap(builder: CaseBuilder, [left, right]: readonly [Plane, Plane], [front, back]: readonly [Plane, Plane], ...sides: (readonly [axis: 0 | 2, side: 0 | 1])[]) {
  addBlock(builder, { share: [left[0], 0, front[0]], offset: [left[1], STRAP.from, front[1]] }, { share: [right[0], 0, back[0]], offset: [right[1], STRAP.to, back[1]] }, CASE_PART.strap, [[1, 0], [1, 1], ...sides])
}
const STRAP_SIDES: readonly [Plane, Plane] = [[0, 0.2], [1, -0.2]]

/** The strap on the two sides of an open part. It stays outside of the leather, so it doesn't go through the cans or through the tray. */
function addStrapSides(builder: CaseBuilder, ...depth: readonly [Plane, Plane]) {
  addStrap(builder, [[0, 0.2], [0, LEATHER.side + 0.1]], depth, [0, 0], [2, 0], [2, 1])
  addStrap(builder, [[1, -LEATHER.side - 0.1], [1, -0.2]], depth, [0, 1], [2, 0], [2, 1])
}

/** Both buckles are in the middle, and the shader moves them apart, see `caseVertex`. So all cases on the shelves are one draw call. */
function addFront(builder: CaseBuilder) {
  for (const side of BOTH) {
    addBlock(
      builder,
      { share: [0.5, 0, 0], offset: [-BUCKLE.width / 2, STRAP_MIDDLE - BUCKLE.height / 2, BUCKLE.front] },
      { share: [0.5, 0, 0], offset: [BUCKLE.width / 2, STRAP_MIDDLE + BUCKLE.height / 2, LEATHER.front] },
      CASE_PART.buckle + (1 + side) / 8, [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0]],
    )
  }
  addBlock(builder, { share: [0, 0, 0], offset: [PANEL.side, PANEL.from, PANEL.front] }, { share: [1, 0, 0], offset: [-PANEL.side, PANEL.to, LEATHER.front] }, CASE_PART.panel, [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0]])
}

function addSidePoster(builder: CaseBuilder) {
  const half = SIDE_POSTER.width / 2
  addBlock(builder, { share: [0, 0, 0.5], offset: [0, SIDE_POSTER.from, -half] }, { share: [1, 0, 0.5], offset: [-SIDE_POSTER.out, SIDE_POSTER.to, half] }, CASE_PART.poster, [[0, 1]])
}

/**
 * The red lining: the inner sides of a space that is open at one end, and the edge of the leather around the opening.
 *
 * @param wall the thickness of the four walls
 * @param open the depth of the opening @param floor the depth of the closed end
 */
function addLining(builder: CaseBuilder, wall: number, open: readonly [number, number], floor: readonly [number, number], side: 0 | 1) {
  const looks = side === 0 ? -1 : 1
  const ring = (axis: 0 | 1, end: 0 | 1, inset: number, [share, offset]: readonly [number, number], other: 0 | 1, otherInset: number): At => {
    const [own, across] = [at(end, inset), at(other, otherInset)]
    const x = axis === 0 ? own : across
    const y = axis === 0 ? across : own
    return { share: [x[0], y[0], share], offset: [x[1], y[1], offset] }
  }
  const add = (points: readonly At[], normal: Triple, part: number) => {
    const place = ({ share, offset }: At) => share.map((each, index) => each * 100 + (offset[index] ?? 0)) as [number, number, number]
    const [a, b, c] = points.map(place) as [[number, number, number], [number, number, number], [number, number, number]]
    const [p, q] = [AXES.map((each) => b[each] - a[each]), AXES.map((each) => c[each] - a[each])] as unknown as [Triple, Triple]
    const cross = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]
    const isOut = AXES.reduce<number>((sum, each) => sum + (cross[each] ?? 0) * normal[each], 0) < 0
    builder.quad(isOut ? points : [...points].reverse(), points.map(() => normal), part)
  }
  for (const axis of BOTH) for (const end of BOTH) {
    const inward: Triple = axis === 0 ? [end === 0 ? 1 : -1, 0, 0] : [0, end === 0 ? 1 : -1, 0]
    add([ring(axis, end, wall, open, 0, wall), ring(axis, end, wall, open, 1, wall), ring(axis, end, wall, floor, 1, wall), ring(axis, end, wall, floor, 0, wall)], inward, CASE_PART.lining)
    const edge = LEATHER.side + LEATHER.round
    if (wall > edge) add([ring(axis, end, edge, open, 0, edge), ring(axis, end, edge, open, 1, edge), ring(axis, end, wall, open, 1, wall), ring(axis, end, wall, open, 0, wall)], [0, 0, looks], CASE_PART.leather)
  }
  add([ring(0, 0, wall, floor, 0, wall), ring(0, 0, wall, floor, 1, wall), ring(0, 1, wall, floor, 1, wall), ring(0, 1, wall, floor, 0, wall)], [0, 0, looks], CASE_PART.lining)
}

/** One item on the board: the leather, eight corners of metal, the strap with its buckles, the panel, and the poster on the side. */
export function createTravelCase(): BufferGeometry {
  const builder = new CaseBuilder()
  addLeather(builder)
  for (const side of BOTH) addCorners(builder, side)
  addStrap(builder, STRAP_SIDES, [[0, STRAP.front], [1, -STRAP.front]], [0, 0], [0, 1], [2, 0], [2, 1])
  addFront(builder)
  addSidePoster(builder)
  return builder.shape.build()
}

/** The case in front of the reader without its front wall. */
export function createOpenCase(): BufferGeometry {
  const builder = new CaseBuilder()
  addLeather(builder, { front: [0, FRONT_WALL_MM], back: WHOLE.back, open: 'front' })
  addLining(builder, CASE_WALL_MM - 0.4, [0, FRONT_WALL_MM], [1, -4], 0)
  addCorners(builder, 0, FRONT_WALL_MM, CORNER_MM - FRONT_WALL_MM)
  addCorners(builder, 1)
  addStrapSides(builder, [0, FRONT_WALL_MM], [1, -STRAP.front])
  addSidePoster(builder)
  return builder.shape.build()
}

/** The front wall. Its back is a flat tray with the lining, where the strip lies. */
export function createFrontWall(): BufferGeometry {
  const builder = new CaseBuilder()
  addLeather(builder, { front: WHOLE.front, back: [0, FRONT_WALL_MM], open: 'back' })
  addLining(builder, TRAY.wall, [0, FRONT_WALL_MM], [0, FRONT_WALL_MM - TRAY.depth], 1)
  addCorners(builder, 0, 0, FRONT_WALL_MM + 0.2)
  addStrap(builder, STRAP_SIDES, [[0, STRAP.front], [0, LEATHER.front + 0.1]], [2, 0])
  addStrapSides(builder, [0, STRAP.front], [0, FRONT_WALL_MM])
  addFront(builder)
  return builder.shape.build()
}
