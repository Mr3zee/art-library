import { Vector3, type BufferGeometry, type Matrix4 } from 'three'
import type { CaseSide, SolidPart } from './objects/SolidBuilder.ts'
import { BENT, type BentSheet } from './solidMarks.ts'

export type Triple = [number, number, number]
export type Bounds = readonly [low: number, high: number]

/** A box with any angles in the room, in millimeters. */
export interface Solid {
  center: Triple
  /** The directions of the edges, each with the length 1, one after the other. */
  axes: number[]
  half: Triple
  /** The upright box around it. */
  min: Triple
  max: Triple
  /** A form with round or cut corners is smaller than its box in these directions. */
  sides: readonly Side[]
}

/** How far a form reaches in one direction. */
export interface Side {
  /** The length of the direction is 1. */
  direction: Triple
  low: number
  high: number
}

/** The box of one piece of a geometry, in the space of its mesh, or in its own space when it has a `place` in the mesh. */
export interface Piece {
  low: Triple
  high: Triple
  sides: readonly Side[]
  /** The object that the piece belongs to, if another object draws it. */
  owner: string | undefined
  place?: Matrix4
}

/** So many directions in the plane of a round form, with the two of its box. A disc is then larger by less than 1 percent. */
const DIRECTIONS = 12
/** A form that fills this part of its box is a box. */
const FULL = 0.97

interface Points {
  getComponent: (index: number, axis: number) => number
}

/** The directions in which a form is smaller than its box, in the plane where the box has the most empty space. */
function sidesOf(position: Points, start: number, end: number, low: Triple, high: Triple): Side[] {
  let [best, least]: [Side[], number] = [[], FULL]
  for (const [first, second] of [[0, 1], [1, 2], [2, 0]] as const) {
    const size = (high[first] - low[first]) * (high[second] - low[second])
    if (size === 0) continue
    const sides = Array.from({ length: DIRECTIONS }, (_, index): Side => {
      const angle = (index * Math.PI) / DIRECTIONS
      const direction: Triple = [0, 0, 0]
      direction[first] = Math.cos(angle)
      direction[second] = Math.sin(angle)
      return { direction, low: Infinity, high: -Infinity }
    })
    for (let index = start; index < end; index++) {
      const [a, b] = [position.getComponent(index, first), position.getComponent(index, second)]
      for (const side of sides) {
        const at = a * side.direction[first] + b * side.direction[second]
        if (at < side.low) side.low = at
        if (at > side.high) side.high = at
      }
    }
    const share = areaInside(sides.map(({ direction, low: from, high: to }) => ({ x: direction[first], y: direction[second], from, to }))) / size
    if (share < least) [best, least] = [sides.filter((_, index) => index % (DIRECTIONS / 2) !== 0), share]
  }
  return best
}

/** The area between pairs of parallel lines. The lines come in the order of their angles. */
function areaInside(lines: readonly { x: number; y: number; from: number; to: number }[]): number {
  const around = [...lines.map(({ x, y, to }) => ({ x, y, at: to })), ...lines.map(({ x, y, from }) => ({ x: -x, y: -y, at: -from }))]
  const corners = around.map((line, index) => {
    const next = around[(index + 1) % around.length] ?? line
    const cross = line.x * next.y - line.y * next.x
    return [(line.at * next.y - next.at * line.y) / cross, (line.x * next.at - next.x * line.at) / cross] as const
  })
  return corners.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = corners[(index + 1) % corners.length] ?? [x, y]
    return sum + (x * nextY - nextX * y) / 2
  }, 0)
}

/** The flat strips of a bent sheet, one between each two columns. A box around the whole sheet would be as deep as its bend. */
function stripsOf(geometry: BufferGeometry, { start, columns, rows }: BentSheet): Piece[] {
  const position = geometry.getAttribute('position')
  return Array.from({ length: columns - 1 }, (_, column) => {
    const [low, high]: [Triple, Triple] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
    for (let row = 0; row < rows; row++) {
      for (const index of [start + row * columns + column, start + row * columns + column + 1]) {
        for (const axis of [0, 1, 2] as const) {
          const value = position.getComponent(index, axis)
          low[axis] = Math.min(low[axis], value)
          high[axis] = Math.max(high[axis], value)
        }
      }
    }
    return { low, high, sides: [], owner: undefined }
  })
}

/** The solid sides of a case, and the edge between each two open sides. A paper that is too large for the case touches this edge on its way out. */
function wallsOf(piece: Piece, wall: number, open: readonly CaseSide[]): Piece[] {
  const { low, high } = piece
  /** The part of the case at these sides. */
  const partAt = (sides: readonly CaseSide[]): Piece => {
    const [from, to]: [Triple, Triple] = [[...low], [...high]]
    for (const side of sides) {
      const axis = AXES.indexOf(side.slice(1)) as 0 | 1 | 2
      // A case that isn't there has no size.
      const deep = Math.min(wall, (high[axis] - low[axis]) / 2)
      if (side.startsWith('+')) from[axis] = high[axis] - deep
      else to[axis] = low[axis] + deep
    }
    return { ...piece, low: from, high: to }
  }
  const edges = open.flatMap((side, index) => open.slice(index + 1).filter((other) => other.slice(1) !== side.slice(1)).map((other) => [side, other]))
  return [...SIDES.filter((side) => !open.includes(side)).map((side) => [side]), ...edges].map(partAt)
}

const AXES = ['x', 'y', 'z']
const SIDES: readonly CaseSide[] = ['-x', '+x', '-y', '+y', '-z', '+z']

/** The boxes of the moving pieces in their own space. These pieces are stiff, so one look is enough. */
const forms = new WeakMap<SolidPart, Piece[]>()

/** The points of a piece before it came to its place. They are 32-bit numbers, so a flat piece is only flat after the rounding. */
function pointsBefore(place: Matrix4, position: Points, start: number, end: number): Points {
  const back = place.clone().invert()
  const points = Array.from({ length: end - start }, (_, index) => {
    const [x, y, z] = ([0, 1, 2] as const).map((axis) => position.getComponent(start + index, axis)) as Triple
    return new Vector3(x, y, z).applyMatrix4(back).toArray().map((value) => Math.round(value * 1000) / 1000)
  })
  return { getComponent: (index, axis) => points[index - start]?.[axis] ?? 0 }
}

/** The pieces that a builder or `joinGeometries` lists in the geometry, without the hollow ones. A geometry without a list is one piece. A case with a paper in it has a piece for each of its sides. */
export function piecesOf(geometry: BufferGeometry): Piece[] {
  const position = geometry.getAttribute('position')
  const bent = geometry.userData[BENT] as readonly BentSheet[] | undefined
  if (bent) return bent.flatMap((sheet) => stripsOf(geometry, sheet))
  const parts = (geometry.userData['parts'] as SolidPart[] | undefined) ?? [{ start: 0, end: position.count }]
  return parts.filter(({ isHollow }) => !isHollow).flatMap((part) => {
    const { moving } = part
    if (!moving) return formOf(part, position)
    // A part that isn't there has no size.
    if (moving.isHidden || !(Math.abs(moving.place.determinant()) > 0)) return []
    const form = forms.get(part) ?? formOf(part, pointsBefore(moving.place, position, part.start, part.end))
    forms.set(part, form)
    const place = moving.place.clone()
    return form.map((piece) => ({ ...piece, place }))
  })
}

function formOf({ start, end, back, owner, wall, open = [] }: SolidPart, points: Points): Piece[] {
  const low: Triple = [Infinity, Infinity, Infinity]
  const high: Triple = [-Infinity, -Infinity, -Infinity]
  for (let index = start; index < end; index++) {
    for (const axis of [0, 1, 2] as const) {
      const value = points.getComponent(index, axis)
      low[axis] = Math.min(low[axis], value)
      high[axis] = Math.max(high[axis], value)
    }
  }
  const sides = sidesOf(points, start, end, low, high)
  // A piece with an open back reaches further back than its points, so only the directions without depth fit it.
  const isOpen = back !== undefined && back < low[2]
  if (isOpen) low[2] = back
  const piece: Piece = { low, high, sides: isOpen ? sides.filter(({ direction }) => direction[2] === 0) : sides, owner }
  return wall === undefined ? [piece] : wallsOf(piece, wall, open)
}

interface NamedPart {
  name: string
  owner: string
  /** One of many equal things in a mesh, for example one label of a shelf. They have one owner and never collide with each other. */
  instance: string
}

/**
 * Pairs the parts of each thing with its parts in the sample before. A thing with another number of parts is new, so it has no pairs.
 * One mesh can have many things, and one of them can get other parts while the others keep theirs.
 */
export function pairParts<Part extends NamedPart>(before: readonly Part[], now: readonly Part[]): [before: Part, now: Part][] {
  const thingsOf = (parts: readonly Part[]) => {
    const things = new Map<string, Part[]>()
    for (const part of parts) {
      const key = `${part.owner} | ${part.name} | ${part.instance}`
      const thing = things.get(key)
      if (thing) thing.push(part)
      else things.set(key, [part])
    }
    return things
  }
  const old = thingsOf(before)
  return [...thingsOf(now)].flatMap(([key, parts]) => {
    const then = old.get(key) ?? []
    return then.length === parts.length ? parts.flatMap((part, at): [Part, Part][] => (then[at] ? [[then[at], part]] : [])) : []
  })
}

/** @param matrix 16 numbers, column by column. Its edges stay upright to each other */
export function box(matrix: ArrayLike<number>, low: Readonly<Triple>, high: Readonly<Triple>, sides: readonly Side[] = []): Solid {
  const center: Triple = [matrix[12] ?? 0, matrix[13] ?? 0, matrix[14] ?? 0]
  const half: Triple = [0, 0, 0]
  const axes = Array.from({ length: 9 }, () => 0)
  for (let axis = 0; axis < 3; axis++) {
    const [x = 0, y = 0, z = 0] = [matrix[axis * 4], matrix[axis * 4 + 1], matrix[axis * 4 + 2]]
    const length = Math.hypot(x, y, z) || 1
    const middle = ((low[axis] ?? 0) + (high[axis] ?? 0)) / 2
    const size = (((high[axis] ?? 0) - (low[axis] ?? 0)) / 2) * length
    half[axis as 0] = size
    for (const [at, value] of [x, y, z].entries()) {
      center[at as 0] += value * middle
      axes[axis * 3 + at] = value / length
    }
  }
  return { center, axes, half, ...uprightAround(center, axes, half), sides: sides.map((side) => sideIn(matrix, side)) }
}

/** The upright box around a turned one. */
function uprightAround(center: Triple, axes: readonly number[], half: Triple): Pick<Solid, 'min' | 'max'> {
  const reach = ([0, 1, 2] as const).map((at) => half.reduce((sum, size, axis) => sum + Math.abs(axes[axis * 3 + at] ?? 0) * size, 0)) as Triple
  return { min: [center[0] - reach[0], center[1] - reach[1], center[2] - reach[2]], max: [center[0] + reach[0], center[1] + reach[1], center[2] + reach[2]] }
}

/** Brings a side from the space of its mesh into the room. The mesh can have another scale in each direction, so its slanted sides turn. */
function sideIn(matrix: ArrayLike<number>, { direction, low, high }: Side): Side {
  const turned: Triple = [0, 0, 0]
  for (const axis of [0, 1, 2] as const) {
    const edge = [0, 1, 2].map((at) => matrix[axis * 4 + at] ?? 0) as Triple
    const square = edge[0] ** 2 + edge[1] ** 2 + edge[2] ** 2 || 1
    for (const at of [0, 1, 2] as const) turned[at] += (direction[axis] * edge[at]) / square
  }
  const length = Math.hypot(...turned) || 1
  const start = turned[0] * (matrix[12] ?? 0) + turned[1] * (matrix[13] ?? 0) + turned[2] * (matrix[14] ?? 0)
  return { direction: [turned[0] / length, turned[1] / length, turned[2] / length], low: (start + low) / length, high: (start + high) / length }
}

/** The solid between two places of its way. The angle of one step is small, so its axes stay almost upright to each other. */
export function between(from: Solid, to: Solid, share: number): Solid {
  const mix = (a: number, b: number) => a + (b - a) * share
  const mixAll = (a: Triple, b: Triple): Triple => [mix(a[0], b[0]), mix(a[1], b[1]), mix(a[2], b[2])]
  const axes = to.axes.map((value, index) => mix(from.axes[index] ?? value, value))
  for (let axis = 0; axis < 9; axis += 3) {
    const length = Math.hypot(axes[axis] ?? 0, axes[axis + 1] ?? 0, axes[axis + 2] ?? 0) || 1
    for (let at = axis; at < axis + 3; at++) axes[at] = (axes[at] ?? 0) / length
  }
  const sides = to.sides.map((side, index): Side => {
    const old = from.sides[index] ?? side
    const direction = mixAll(old.direction, side.direction)
    const length = Math.hypot(...direction) || 1
    return { direction: [direction[0] / length, direction[1] / length, direction[2] / length], low: mix(old.low, side.low), high: mix(old.high, side.high) }
  })
  const [center, half] = [mixAll(from.center, to.center), mixAll(from.half, to.half)]
  // In the middle of a turn, a corner can stand out farther than at both ends.
  return { center, axes, half, ...uprightAround(center, axes, half), sides }
}

/** The longest way of a corner between two places, or a little more. */
export function wayBetween(from: Solid, to: Solid): number {
  return Math.max(...([0, 1, 2] as const).map((axis) => Math.max(Math.abs(to.min[axis] - from.min[axis]), Math.abs(to.max[axis] - from.max[axis])))) * Math.sqrt(3)
}

/** The angle between two places of a solid: the one of its axis that turned the most. */
export function turnBetween(from: Solid, to: Solid): number {
  const ends = [0, 3, 6].map((axis) => Math.hypot(...[0, 1, 2].map((at) => (to.axes[axis + at] ?? 0) - (from.axes[axis + at] ?? 0))))
  return 2 * Math.asin(Math.min(1, Math.max(...ends) / 2))
}

/** A thing on a tray of a wheel goes on an arc and doesn't turn. No such arc is smaller than this. */
const BEND_MM = 200

/**
 * The distance between the straight way of {@link between} and the real way. `between` turns a solid around its middle as the room does, so only the way of the
 * middle is wrong: it goes on an arc when the thing turns around another line. The corners go farther, but they don't make the difference larger.
 */
export function bendBetween(from: Solid, to: Solid): number {
  const way = Math.hypot(...([0, 1, 2] as const).map((axis) => to.center[axis] - from.center[axis]))
  return Math.max(way ** 2 / (8 * BEND_MM), (way / 2) * Math.tan(turnBetween(from, to) / 4))
}

/** The least size of a solid. */
export function thicknessOf({ half }: Solid): number {
  const thin = 2 * Math.min(...half)
  return thin < ROUNDING_MM ? 0 : thin
}
/** A face has no thickness, but its place in the room can leave a tiny one after the rounding. No sheet is so thin. */
const ROUNDING_MM = 1e-6

/**
 * The shortest way that takes two boxes apart, or a number that isn't positive when they don't touch. A thin sheet in the
 * middle of a book is as deep as the way out of the book, and not only as deep as the sheet.
 */
export function depthBetween(a: Solid, b: Solid): number {
  const x = b.center[0] - a.center[0]
  const y = b.center[1] - a.center[1]
  const z = b.center[2] - a.center[2]
  let least = Infinity
  const test = (nx: number, ny: number, nz: number): boolean => {
    const length = Math.hypot(nx, ny, nz)
    // Two parallel edges have no direction between them.
    if (length < 1e-4) return true
    let reach = 0
    for (const { axes, half } of [a, b]) {
      for (let axis = 0; axis < 3; axis++) {
        reach += Math.abs((axes[axis * 3] ?? 0) * nx + (axes[axis * 3 + 1] ?? 0) * ny + (axes[axis * 3 + 2] ?? 0) * nz) * (half[axis as 0])
      }
    }
    least = Math.min(least, (reach - Math.abs(x * nx + y * ny + z * nz)) / length)
    return least > 0
  }
  for (const { axes } of [a, b]) for (let axis = 0; axis < 9; axis += 3) if (!test(axes[axis] ?? 0, axes[axis + 1] ?? 0, axes[axis + 2] ?? 0)) return least
  for (let i = 0; i < 9; i += 3) {
    for (let j = 0; j < 9; j += 3) {
      const [ax = 0, ay = 0, az = 0] = [a.axes[i], a.axes[i + 1], a.axes[i + 2]]
      const [bx = 0, by = 0, bz = 0] = [b.axes[j], b.axes[j + 1], b.axes[j + 2]]
      if (!test(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx)) return least
    }
  }
  for (const [round, other] of [[a, b], [b, a]] as const) {
    for (const { direction: [nx, ny, nz], low, high } of round.sides) {
      const middle = other.center[0] * nx + other.center[1] * ny + other.center[2] * nz
      let reach = 0
      for (let axis = 0; axis < 3; axis++) reach += Math.abs((other.axes[axis * 3] ?? 0) * nx + (other.axes[axis * 3 + 1] ?? 0) * ny + (other.axes[axis * 3 + 2] ?? 0) * nz) * other.half[axis as 0]
      least = Math.min(least, high - (middle - reach), middle + reach - low)
      if (least <= 0) return least
    }
  }
  return least
}

/** At the start or at the end of a passage, the two things can touch. */
const TOUCH_MM = 0.5

/**
 * The place where one thing goes through another one between two samples. Before, it is completely on one side of the other thing, and after that on its
 * other side. Both can be as thin as paper, so the depth between them says nothing about it.
 *
 * @returns the two things where they are level with each other, or `null` when they don't meet there
 */
export function passage(fromA: Solid, a: Solid, fromB: Solid, b: Solid): [Solid, Solid] | null {
  for (const { axes } of [a, b]) {
    for (let axis = 0; axis < 9; axis += 3) {
      const normal: Triple = [axes[axis] ?? 0, axes[axis + 1] ?? 0, axes[axis + 2] ?? 0]
      const [before, after] = [apartIn(normal, fromA, fromB), apartIn(normal, a, b)]
      if (Math.min(before.gap, after.gap) < -TOUCH_MM || Math.sign(before.way) === Math.sign(after.way)) continue
      const share = before.way / (before.way - after.way)
      const level: [Solid, Solid] = [between(fromA, a, share), between(fromB, b, share)]
      if (depthBetween(...level) > 0) return level
    }
  }
  return null
}

/** How far two solids are from each other in one direction: from middle to middle, and the free space between them. */
function apartIn(normal: Triple, a: Solid, b: Solid): { way: number; gap: number } {
  const along = (solid: Solid, axis: number) => Math.abs((solid.axes[axis * 3] ?? 0) * normal[0] + (solid.axes[axis * 3 + 1] ?? 0) * normal[1] + (solid.axes[axis * 3 + 2] ?? 0) * normal[2]) * (solid.half[axis] ?? 0)
  const way = ([0, 1, 2] as const).reduce<number>((sum, axis) => sum + (b.center[axis] - a.center[axis]) * normal[axis], 0)
  const reach = [0, 1, 2].reduce((sum, axis) => sum + along(a, axis) + along(b, axis), 0)
  return { way, gap: Math.abs(way) - reach }
}
