import { BufferAttribute, BufferGeometry, Curve, LatheGeometry, Vector2, Vector3 } from 'three'
import { joinGeometries } from '../../objects/joinGeometries.ts'
import { at } from '../../objects/parts.ts'
import { GRAIN_TILE, type Block, type SolidBuilder } from '../../objects/SolidBuilder.ts'
import { hash } from '../../../design/noise.ts'

/** The shadow of the brass on the cabinet and beside it leaves out details that are smaller than this. All of this brass is one piece, see `joinPieces`. */
export const BRASS_SHADOW_CELL = 2.5

type Point = readonly [number, number, number]

/** The texture coordinates before `SolidBuilder.add`, which makes them smaller. Then one tile of the texture has its real size. */
const onGrain = (along: number, across: number) => [(along / GRAIN_TILE.length) * 10, (across / GRAIN_TILE.width) * 5] as const

/** Collects a grid of points with their own normals. */
class Surface {
  readonly positions: number[] = []
  readonly normals: number[] = []
  readonly uvs: number[] = []
  readonly indices: number[] = []

  get count() {
    return this.positions.length / 3
  }

  push(position: Point, normal: Point, along: number, across: number) {
    const length = Math.hypot(...normal) || 1
    this.positions.push(...position)
    this.normals.push(normal[0] / length, normal[1] / length, normal[2] / length)
    this.uvs.push(...onGrain(along, across))
  }

  /** Closes the space between points in rows, counter-clockwise as seen from outside. */
  grid(start: number, rows: number, columns: number) {
    for (let row = 0; row < rows - 1; row++) {
      for (let column = 0; column < columns - 1; column++) {
        const [a, b] = [start + row * columns + column, start + (row + 1) * columns + column]
        this.indices.push(a, a + 1, b + 1, a, b + 1, b)
      }
    }
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3))
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3))
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uvs), 2))
    geometry.setIndex(this.indices)
    return geometry
  }
}

/** The front of a soft plate in a `SolidBuilder`, for `SolidBuilder.contact`. @param middleX and `middleY`: the middle of the plate */
export const frontOfPlate = (middleX: number, middleY: number) => ({
  tint: 1,
  uvAt: (x: number, y: number) => {
    const [along, across] = onGrain(y - middleY, x - middleX)
    return [along * 0.1 + hash(0, 2, 5), across * 0.2 + hash(0, 3, 5)] as const
  },
})

export interface SoftPlateForm {
  width: number
  height: number
  depth: number
  /** The radius of the corners: one number, or the upper left, upper right, lower right, and lower left one. */
  round: number | readonly [number, number, number, number]
  /** The radius of the edge around the front. */
  bevel: number
  /** The parts of a corner, and of the edge around the front. */
  corners?: number
  steps?: number
  /** The lower end is wider by this part of the width, and the upper end is narrower. */
  taper?: number
  /** How much the light turns from the middle of the front to its edges. A cast front is never flat, so a soft light lies on it. */
  crown?: number
}

/** A cast or pressed piece: a plate with round corners and a round edge around its front. The lower left corner of its back is the origin. */
export function softPlate({ width, height, depth, round, bevel, corners = 12, steps = 5, taper = 0, crown = 0 }: SoftPlateForm): BufferGeometry {
  const surface = new Surface()
  const [upperLeft, upperRight, lowerRight, lowerLeft] = typeof round === 'number' ? [round, round, round, round] : round
  const outline = ([[1, 1, upperRight], [-1, 1, upperLeft], [-1, -1, lowerLeft], [1, -1, lowerRight]] as const).flatMap(([sideX, sideY, radius], corner) =>
    Array.from({ length: corners + 1 }, (_, step) => {
      const angle = ((corner + step / corners) * Math.PI) / 2
      return { outX: Math.cos(angle), outY: Math.sin(angle), x: sideX * (width / 2 - radius), y: sideY * (height / 2 - radius), radius }
    }))
  const place = (x: number, y: number, z: number): Point => [width / 2 + x * (1 - (taper * y) / height), height / 2 + y, z]
  // The rings go from the back over the side and the round edge to the front.
  const rings = [{ inset: 0, z: 0, out: 1, front: 0 }, ...Array.from({ length: steps + 1 }, (_, step) => {
    const angle = (step / steps) * (Math.PI / 2)
    return { inset: bevel * (1 - Math.cos(angle)), z: depth - bevel + bevel * Math.sin(angle), out: Math.cos(angle), front: Math.sin(angle) }
  })]
  /** The normal of the front at a place from its middle. */
  const crowned = (x: number, y: number): Point => [(x / width) * 2 * crown, (y / height) * 2 * crown, 1]
  for (const { inset, z, out, front } of rings) {
    for (const index of [...outline.keys(), 0]) {
      const { outX, outY, x, y, radius } = outline[index] as (typeof outline)[number]
      // An edge that is rounder than the corner ends in the middle of the corner.
      const reach = radius - inset
      const [atX, atY] = [x + outX * reach, y + outY * reach]
      const [leanX, leanY] = crowned(atX, atY)
      // The picture of the surface goes on around the edge and down the side, or it would be drawn out to lines there.
      const down = depth - z
      surface.push(place(atX, atY, z), [outX * out + leanX * front, outY * out + leanY * front, front], atY + outY * down, atX + outX * down)
    }
  }
  surface.grid(0, rings.length, outline.length + 1)
  for (const [ring, z, front] of [[rings.length - 1, depth, 1], [0, 0, -1]] as const) {
    const start = surface.count
    surface.push(place(0, 0, z), [0, 0, front], 0, 0)
    const isFront = front === 1
    for (const index of [...outline.keys(), 0]) {
      const at = (ring * (outline.length + 1) + index) * 3
      const [x, y] = [surface.positions[at] ?? 0, surface.positions[at + 1] ?? 0]
      surface.push([x, y, z], isFront ? crowned(x - width / 2, y - height / 2) : [0, 0, front], y - height / 2, x - width / 2)
    }
    for (let index = 1; index <= outline.length; index++) surface.indices.push(start, ...(isFront ? [start + index, start + index + 1] : [start + index + 1, start + index]))
  }
  return surface.build()
}

const SIDES = [
  { normal: [1, 0, 0], right: [0, 0, -1], up: [0, 1, 0] },
  { normal: [-1, 0, 0], right: [0, 0, 1], up: [0, 1, 0] },
  { normal: [0, 1, 0], right: [1, 0, 0], up: [0, 0, -1] },
  { normal: [0, -1, 0], right: [1, 0, 0], up: [0, 0, 1] },
  { normal: [0, 0, 1], right: [1, 0, 0], up: [0, 1, 0] },
  { normal: [0, 0, -1], right: [-1, 0, 0], up: [0, 1, 0] },
] as const

/** The end grain takes more oil, so it is darker. */
const END_TINT = 0.74

/** A board whose edges and corners are round, where `SolidBuilder.block` cuts them off flat. For a large edge that the reader sees near. */
export function addSoftBlock(wood: SolidBuilder, { x, y, z, width, height, depth, bevel, grain, seed, tint = 1 }: Block, steps = 4) {
  const size = [width, height, depth] as const
  const round = Math.min(bevel, width / 2.01, height / 2.01, depth / 2.01)
  const along = 'xyz'.indexOf(grain)
  const [first = 0, second = 0] = [0, 1, 2].filter((axis) => axis !== along)
  const surface = new Surface()
  const stops = (length: number) => {
    const inner = length / 2 - round
    const edge = Array.from({ length: steps + 1 }, (_, step) => Math.tan((step / steps) * (Math.PI / 4)) * round)
    return [...edge.map((each) => -inner - each).reverse(), ...edge.map((each) => inner + each)]
  }
  const tone = tint * (0.93 + hash(seed, 1, 5) * 0.14)
  for (const { normal, right, up } of SIDES) {
    const axisOf = (direction: readonly number[]) => direction.findIndex((each) => each !== 0)
    const [columns, rows] = [stops(size[axisOf(right)] ?? 0), stops(size[axisOf(up)] ?? 0)]
    const start = surface.count
    for (const row of rows) {
      for (const column of columns) {
        const flat = [0, 1, 2].map((axis) => ((normal[axis] ?? 0) * (size[axis] ?? 0)) / 2 + (right[axis] ?? 0) * column + (up[axis] ?? 0) * row)
        const core = flat.map((each, axis) => Math.max(-(size[axis] ?? 0) / 2 + round, Math.min((size[axis] ?? 0) / 2 - round, each)))
        const out = flat.map((each, axis) => each - (core[axis] ?? 0)) as [number, number, number]
        const length = Math.hypot(...out) || 1
        const place = core.map((each, axis) => each + ((out[axis] ?? 0) / length) * round) as [number, number, number]
        // The boards of one log: the grain goes over the edge.
        surface.push(place, out, place[along] ?? 0, (place[first] ?? 0) + (place[second] ?? 0))
      }
    }
    surface.grid(start, rows.length, columns.length)
  }
  const half = (size[along] ?? 0) / 2
  wood.add(surface.build(), at(x + width / 2, y + height / 2, z + depth / 2), (...place) => (Math.abs(place[along] ?? 0) > half - round * 0.4 ? tone * END_TINT : tone), seed)
}

/** How close the lines of the wood are on a frame from a bent strip, against a board. */
const VENEER = { front: 1.6, side: 1 } as const

/**
 * A frame from one bent strip: the grain goes around its corners. The two halves are a mirror picture of each
 * other, as veneer from one cut, so no joint shows. The lower left corner of its back is the origin.
 */
export function hoop({ width, height, depth, wall, round, bevel, corners = 10 }: { width: number; height: number; depth: number; wall: number; round: number; bevel: number; corners?: number }): BufferGeometry {
  const surface = new Surface()
  const way: { x: number; y: number; outX: number; outY: number }[] = [{ x: width / 2, y: 0, outX: 0, outY: -1 }]
  for (const [corner, [x, y]] of ([[width - round, round], [width - round, height - round], [round, height - round], [round, round]] as const).entries()) {
    if (corner === 2) way.push({ x: width / 2, y: height, outX: 0, outY: 1 })
    for (let step = 0; step <= corners; step++) {
      const angle = ((corner - 1 + step / corners) * Math.PI) / 2
      const [outX, outY] = [Math.cos(angle), Math.sin(angle)]
      way.push({ x: x + outX * round, y: y + outY * round, outX, outY })
    }
  }
  way.push({ x: width / 2, y: 0, outX: 0, outY: -1 })
  // The section of the strip, from its inner side over the front to the outer side and the back: how far inside, the depth, and the direction.
  const section: { inside: number; z: number; out: number; front: number }[] = []
  for (const [turn, [inside, z]] of ([[wall - bevel, depth - bevel], [bevel, depth - bevel], [bevel, bevel], [wall - bevel, bevel]] as const).entries()) {
    for (let step = 0; step <= 3; step++) {
      const angle = Math.PI - ((turn + step / 3) * Math.PI) / 2
      section.push({ inside: inside - Math.cos(angle) * bevel, z: z + Math.sin(angle) * bevel, out: Math.cos(angle), front: Math.sin(angle) })
    }
  }
  section.push(section[0] as (typeof section)[number])
  const steps = way.map(({ x, y }, index) => (index === 0 ? 0 : Math.hypot(x - (way[index - 1]?.x ?? x), y - (way[index - 1]?.y ?? y))))
  const half = steps.reduce((sum, step) => sum + step, 0) / 2
  let along = 0
  way.forEach(({ x, y, outX, outY }, index) => {
    along += steps[index] ?? 0
    let across = 0
    section.forEach(({ inside, z, out, front }, part) => {
      const last = section[part - 1]
      // The small front shows some lines of the wood, and the wide side has them farther apart: a thin veneer is no stack of boards.
      if (last) across += Math.hypot(inside - last.inside, z - last.z) * (Math.abs(z - last.z) > depth / 2 ? VENEER.side : VENEER.front)
      surface.push([x - outX * inside, y - outY * inside, z], [outX * out, outY * out, front], Math.min(along, 2 * half - along), across)
    })
  })
  surface.grid(0, way.length, section.length)
  return surface.build()
}

/** The path of a coiled cord around a soft line. The coils end at both ends of the line. */
export class Coil extends Curve<Vector3> {
  private readonly line: Curve<Vector3>
  private readonly turns: number
  private readonly radius: number
  private readonly lead: number

  /** @param lead the part of the line at each end where the cord is straight, because a plug holds it */
  constructor(line: Curve<Vector3>, turns: number, radius: number, lead = 0) {
    super()
    this.lead = lead
    this.line = line
    this.turns = turns
    this.radius = radius
  }

  override getPoint(share: number, target = new Vector3()): Vector3 {
    const along = this.line.getTangentAt(share)
    const side = new Vector3(0, 0, 1).addScaledVector(along, -along.z).normalize()
    const angle = share * this.turns * Math.PI * 2
    // The last turn goes to the middle, where the plug holds the cord.
    const free = Math.min(1, Math.max(0, Math.min(share, 1 - share) - this.lead) * this.turns)
    const reach = this.radius * free * free * (3 - 2 * free)
    return target.copy(this.line.getPointAt(share)).addScaledVector(side, Math.cos(angle) * reach).addScaledVector(along.cross(side), Math.sin(angle) * reach)
  }
}

/** A place on the way of a strip, and the direction of the way there, with the length 1. */
export interface StripPoint {
  x: number
  y: number
  alongX: number
  alongY: number
}

/** A flat strip that follows a line of [x, y] and is `width` wide along Z. Its middle is at z = 0. */
export const ribbon = (line: Curve<Vector3>, parts: number, width: number, thickness: number): BufferGeometry =>
  ribbonAlong(Array.from({ length: parts + 1 }, (_, part) => {
    const [{ x, y }, along] = [line.getPointAt(part / parts), line.getTangentAt(part / parts)]
    return { x, y, alongX: along.x, alongY: along.y }
  }), width, thickness)

/**
 * A flat strip through points. A bend has as many of them as it needs to look round.
 *
 * @param width one number, or the width at a point
 */
export function ribbonAlong(points: readonly StripPoint[], width: number | ((point: number) => number), thickness: number): BufferGeometry {
  const surface = new Surface()
  const thin = thickness / 2
  const halfAt = (point: number) => (typeof width === 'number' ? width : width(point)) / 2
  // The four sides of the strip: which edge on Z, which face, and the direction of the light.
  const section = [[-1, thin, 0, 1], [1, thin, 0, 1], [1, thin, 1, 0], [1, -thin, 1, 0], [1, -thin, 0, -1], [-1, -thin, 0, -1], [-1, -thin, -1, 0], [-1, thin, -1, 0]] as const
  let length = 0
  points.forEach(({ x, y, alongX, alongY }, part) => {
    const before = points[part - 1]
    if (before) length += Math.hypot(x - before.x, y - before.y)
    const half = halfAt(part)
    // Where the strip gets narrower, its two edges look a little along the way.
    const [from, to] = [points[Math.max(0, part - 1)], points[Math.min(points.length - 1, part + 1)]]
    const way = from && to ? Math.hypot(to.x - from.x, to.y - from.y) : 0
    const lean = way > 0 ? (halfAt(Math.max(0, part - 1)) - halfAt(Math.min(points.length - 1, part + 1))) / way : 0
    for (const [edge, up, side, out] of section) {
      const along = side === 0 ? 0 : lean
      surface.push([x - alongY * up, y + alongX * up, edge * half], [-alongY * out + alongX * along, alongX * out + alongY * along, side], length, edge * half + up)
    }
  })
  for (let part = 0; part < points.length - 1; part++) {
    for (let face = 0; face < section.length; face += 2) {
      const [a, b] = [part * section.length + face, (part + 1) * section.length + face]
      surface.indices.push(a, a + 1, b + 1, a, b + 1, b)
    }
  }
  for (const [part, side] of [[0, -1], [points.length - 1, 1]] as const) {
    const point = points[part]
    if (!point) continue
    const { x, y, alongX, alongY } = point
    const [start, half] = [surface.count, halfAt(part)]
    for (const [z, up] of [[-half, -thin], [half, -thin], [half, thin], [-half, thin]] as const) surface.push([x - alongY * up, y + alongX * up, z], [alongX * side, alongY * side, 0], up, z)
    surface.indices.push(...(side === 1 ? [start, start + 2, start + 1, start, start + 3, start + 2] : [start, start + 1, start + 2, start, start + 2, start + 3]))
  }
  return surface.build()
}

/**
 * A closed body along a way: each place has a ring of points around it. The normals come from the neighbors of a point.
 *
 * @param places the places of the rings, in rising order
 * @param pointAt the point at a place and at a part of the ring from 0 to 1. Seen from outside, the ring goes to the right while the way goes up
 */
export function loft(places: readonly number[], columns: number, pointAt: (place: number, around: number) => Point): BufferGeometry {
  const surface = new Surface()
  const [first, last] = [places[0] ?? 0, places.at(-1) ?? 0]
  const step = 1e-3
  const between = (from: Point, to: Point) => new Vector3(...to).sub(new Vector3(...from))
  let way = 0
  places.forEach((place, row) => {
    const before = places[row - 1]
    if (before !== undefined) way += between(pointAt(before, 0), pointAt(place, 0)).length()
    for (let column = 0; column <= columns; column++) {
      const around = column / columns
      const along = between(pointAt(Math.max(first, place - step), around), pointAt(Math.min(last, place + step), around))
      const across = between(pointAt(place, around - step), pointAt(place, around + step))
      const { x, y, z } = across.cross(along)
      surface.push(pointAt(place, around), [x, y, z], way, around * 40)
    }
  })
  surface.grid(0, places.length, columns + 1)
  return surface.build()
}

/** A form of three.js that keeps its parts. The builder gives a round form the facets for a near view, and a far thing doesn't need them. */
export const plain = (geometry: BufferGeometry): BufferGeometry => {
  const copy = new BufferGeometry().copy(geometry)
  geometry.dispose()
  return copy
}

/** The largest distance between a facet of a far thing and the real curve, in millimeters: a half of a pixel in a picture with 4 times the size of the room. */
const FAR_CHORD = 0.08
/** A number of facets with a corner at each of the four sides, so a round piece has its full width there. */
export const farFacets = (radius: number) => 4 * Math.max(4, Math.ceil(Math.PI / Math.acos(1 - FAR_CHORD / Math.max(1, radius)) / 4))
/** Two parts of a profile with a larger angle between them have an edge. It is a cosine. */
const FAR_EDGE = 0.45

/** A piece from the lathe for a thing that the reader never sees near: its rings are exactly the points of the profile, and its facets fit its size. */
export function farTurned(profile: readonly (readonly [number, number])[]): BufferGeometry {
  const points = profile.map(([radius, high]) => new Vector2(radius, high))
  const runs: Vector2[][] = [[]]
  points.forEach((point, index) => {
    runs.at(-1)?.push(point)
    const [before, after] = [points[index - 1], points[index + 1]]
    if (before && after && point.clone().sub(before).normalize().dot(after.clone().sub(point).normalize()) < FAR_EDGE) runs.push([point])
  })
  const facets = farFacets(Math.max(...points.map(({ x }) => x)))
  const parts = runs.map((run) => new LatheGeometry(run, facets))
  const merged = joinGeometries(parts)
  for (const part of parts) part.dispose()
  return merged
}

export interface DrilledDisc {
  radius: number
  /** The free middle of the disc. A hub covers it. */
  inner: number
  depth: number
  bevel?: number
  /** A circle of holes: the distance from the middle of the disc, the radius, the angle of the first one, and the angle to the next one. */
  holes: { reach: number; radius: number; first: number; step: number; count: number }
  /** How much the light turns from the middle of the front to its edge. A pressed disc is never flat, so a line of light goes over it. */
  crown?: number
  /** The parts of a hole, and of the outline between two holes. */
  parts?: number
  /** The parts of the outline. */
  around?: number
  /** Another disc hides the edges of this one, so they are flat. */
  isBehind?: boolean
}

/**
 * A round plate with a circle of holes and soft edges. Its middle is the origin, and its back is at z = 0. Each hole has a cell of its own: a part of
 * the ring between two angles. Straight lines go from the edge of the hole to the edge of its cell, so no triangle can cross another hole.
 */
export function drilledDisc({ radius, inner, depth, bevel = 0.35, crown = 0, holes, parts = 32, around: sides = 72, isBehind = false }: DrilledDisc): BufferGeometry {
  const surface = new Surface()
  const { reach, step, first, count } = holes
  const [outline, half, edge] = [radius - bevel, step / 2, holes.radius + bevel]
  // The round edge from the front to the back: how far it is behind the outline, and where it looks. The reader sees its front half near.
  const rounds = (isBehind ? [90, 0, 0, -90] : [90, 45, 0, 0, -90]).map((degrees, index, all) => {
    const angle = (degrees * Math.PI) / 180
    return { back: bevel * (1 - Math.cos(angle)), out: Math.cos(angle), z: (index < all.length - 2 ? depth - bevel : bevel) + bevel * Math.sin(angle), front: Math.sin(angle) }
  })
  /** Two rows of points, the outer one first, as the front and as the back of the disc. */
  const faces = (outer: readonly (readonly [number, number])[], within: readonly (readonly [number, number])[]) => {
    for (const [z, front, rows] of [[depth, 1, [outer, within]], [0, -1, [within, outer]]] as const) {
      const start = surface.count
      for (const [x, y] of rows.flat()) surface.push([x, y, z], [(x / radius) * crown, (y / radius) * crown, front], y, x)
      surface.grid(start, 2, outer.length)
    }
  }
  const arc = (from: number, to: number, size: number) => Array.from({ length: parts + 1 }, (_, part) => {
    const angle = from + ((to - from) * part) / parts
    return [Math.cos(angle) * size, Math.sin(angle) * size] as const
  })
  const corners = [[outline, -half], [outline, half], [inner, half], [inner, -half]].map(([size = 0, angle = 0]) => Math.atan2(Math.sin(angle) * size, Math.cos(angle) * size - reach))
  const rays = [...Array.from({ length: parts }, (_, part) => (part / parts) * Math.PI * 2 - Math.PI), Math.PI, ...corners].sort((a, b) => a - b)
  /** The way from the middle of a hole to the edge of its cell. */
  const wayOut = (angle: number) => {
    const [x, y] = [Math.cos(angle), Math.sin(angle)]
    const toCircle = (size: number, sign: 1 | -1) => -reach * x + sign * Math.sqrt((reach * x) ** 2 - reach ** 2 + size ** 2)
    const toSide = (side: number) => (reach * Math.sin(side)) / (y * Math.cos(side) - x * Math.sin(side))
    return Math.min(...[toCircle(outline, 1), toCircle(inner, -1), toSide(half), toSide(-half)].filter((way) => way > 0))
  }
  for (let hole = 0; hole < count; hole++) {
    const turn = first + hole * step
    const place = (angle: number, way: number) => {
      const [x, y] = [reach + Math.cos(angle) * way, Math.sin(angle) * way]
      return [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)] as const
    }
    faces(rays.map((angle) => place(angle, wayOut(angle))), rays.map((angle) => place(angle, edge)))
    const start = surface.count
    for (const { back, out, z, front } of rounds) for (const angle of rays) {
      surface.push([...place(angle, holes.radius + back), z], [-Math.cos(angle + turn) * out, -Math.sin(angle + turn) * out, front], z, angle * holes.radius)
    }
    surface.grid(start, rounds.length, rays.length)
  }
  const [from, to] = [first + (count - 0.5) * step, first - half + Math.PI * 2]
  if (to - from > 1e-3) faces(arc(from, to, outline), arc(from, to, inner))
  const start = surface.count
  const around = Array.from({ length: sides + 1 }, (_, part) => (part / sides) * Math.PI * 2)
  for (const { back, out, z, front } of rounds.toReversed()) for (const angle of around) {
    surface.push([Math.cos(angle) * (radius - back), Math.sin(angle) * (radius - back), z], [Math.cos(angle) * out, Math.sin(angle) * out, front], z, angle * radius)
  }
  surface.grid(start, rounds.length, around.length)
  return surface.build()
}

/** The edges of many turns of film, seen from the side: each turn has its own height and tone. The axis is Y, and the middle is at y = 0. A flat disc closes the back, because a reel hides it. */
export function woundFilm(from: number, to: number, width: number): BufferGeometry {
  const turns = Math.round((to - from) / 4.6)
  const half = width / 2
  const front = Array.from({ length: turns + 1 }, (_, turn) => {
    const radius = from + ((to - from) * turn) / turns
    return [new Vector2(radius - 0.35, half - 0.1 - hash(turn, 3, 9) * 0.5), new Vector2(radius, half - hash(turn, 5, 9) * 0.35)]
  }).flat()
  return plain(new LatheGeometry([new Vector2(from, -half), new Vector2(to, -half), ...front.toReversed()], farFacets(to)))
}
