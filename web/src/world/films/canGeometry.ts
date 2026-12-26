import { BufferAttribute, BufferGeometry } from 'three'
import { boardBelow, FRONT_FOOT_MM, frontFoot, HAND_FACES, LID, SEAM_MM, SHELF_FACES, STAND, WALL_MM, WIRE } from './canForm.ts'

/**
 * The parts of a can for the shader, see `canShader.ts`. On the flat rim, the light makes the lips. The rim of the can in the hand has real ones.
 */
const PART = { flatRim: 0, shapedRim: 0.25, lid: 1, bottom: 2, wire: 4 } as const

/** A ring around the axis: its place along the axis, how far it is below the rim, and how far its normal looks along the axis. */
interface Ring { x: readonly [share: number, offset: number]; inset: number; side: number }

const FLAT_RIM: Ring[] = [{ x: [0, 0], inset: 0, side: 0 }, { x: [1, 0], inset: 0, side: 0 }]
/** The band is 0.5 mm below the lip. */
const LIP: Ring[] = [
  { x: [0, 0], inset: 0.9, side: -1 }, { x: [0, 0.35], inset: 0.25, side: -0.7 }, { x: [0, 0.9], inset: 0, side: 0 },
  { x: [0, 1.5], inset: 0.25, side: 0.7 }, { x: [0, 1.7], inset: 0.5, side: 0 },
]
const SHAPED_RIM: Ring[] = [...LIP, ...LIP.map(({ x, inset, side }): Ring => ({ x: [1, -x[1]], inset, side: -side })).reverse()]

/**
 * Points in the coordinates of an item: each one has a share of the size of the item (`anchor`) and a distance in millimeters (`position`). `part` has the number
 * of the part and two more numbers for the shader.
 */
export class ShapeBuilder {
  private readonly anchors: number[] = []
  private readonly offsets: number[] = []
  private readonly normals: number[] = []
  private readonly parts: number[] = []
  private readonly indices: number[] = []

  point(anchor: readonly [number, number, number], offset: readonly [number, number, number], normal: readonly [number, number, number], part: number, more: number | readonly [number, number] = 0): number {
    this.anchors.push(...anchor, 0)
    this.offsets.push(...offset)
    this.normals.push(...normal)
    const [second, angle] = typeof more === 'number' ? [1, more] : more
    this.parts.push(part, second, angle)
    return this.anchors.length / 4 - 1
  }

  face(...indices: number[]) {
    this.indices.push(...indices)
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry()
    const add = (name: string, values: number[], size: number) => geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size))
    add('position', this.offsets, 3)
    add('anchor', this.anchors, 4)
    add('normal', this.normals, 3)
    add('part', this.parts, 3)
    add('uv', Array.from({ length: (this.offsets.length / 3) * 2 }, () => 0), 2)
    geometry.setIndex(this.indices)
    return geometry
  }
}

/** The angles from the back of the can over its foot, its front, and its head to its back again. */
function anglesOf({ front, back }: { front: number; back: number }): number[] {
  const half = Array.from({ length: back / 2 }, (_, index) => -Math.PI + (index / back) * Math.PI)
  const middle = Array.from({ length: front + 1 }, (_, index) => -Math.PI / 2 + (index / front) * Math.PI)
  return [...half, ...middle, ...half.map((angle) => -angle).reverse()]
}

/** A round face across the axis of the can. Its edge is at the ring, and `side` is where it looks to. */
interface Face { ring: Ring; side: 1 | -1; part: number }

/** One more surface around the axis. `out` is 1 when it looks away from the axis, and -1 when it looks to it. */
interface Wall { rings: readonly Ring[]; out: 1 | -1; part: number }

function buildCan(faces: { front: number; back: number }, rings: readonly Ring[], rimPart: number, ends?: readonly Face[], walls: readonly Wall[] = []): BufferGeometry {
  const shape = new ShapeBuilder()
  const angles = anglesOf(faces)
  const pointAt = (x: Ring['x'], angle: number, inset: number, normal: readonly [number, number, number], part: number) => {
    const [up, out] = [Math.sin(angle), Math.cos(angle)]
    return shape.point([x[0], (1 + up) / 2, (1 - out) / 2], [x[1], -inset * up, -inset * out], normal, part, angle)
  }
  for (const { rings: profile, out, part } of [{ rings, out: 1, part: rimPart }, ...walls]) {
    const rows = profile.map(({ x, inset, side }) => angles.map((angle) => {
      const flat = Math.sqrt(1 - side * side) * out
      return pointAt(x, angle, inset, [side, Math.sin(angle) * flat, Math.cos(angle) * flat], part)
    }))
    rows.slice(1).forEach((row, ring) => {
      for (let index = 0; index + 1 < angles.length; index++) {
        const [a = 0, b = 0, c = 0, d = 0] = [rows[ring]?.[index], row[index], row[index + 1], rows[ring]?.[index + 1]]
        shape.face(a, b, c, a, c, d)
      }
    })
  }
  const inset = rings[0]?.inset ?? 0
  const closed: readonly Face[] = [{ ring: { x: [0, 0], inset, side: -1 }, side: -1, part: PART.bottom }, { ring: { x: [1, 0], inset, side: 1 }, side: 1, part: PART.lid }]
  for (const { ring: { x, inset: edge }, side, part } of ends ?? closed) {
    const points = angles.slice(0, -1).map((angle) => pointAt(x, angle, edge, [side, 0, 0], part))
    // A strip from edge to edge has less thin triangles than a fan.
    let [low, high] = [0, points.length - 1]
    for (let isLow = true; high - low > 1; isLow = !isLow) {
      const [a = 0, b = 0, c = 0] = (isLow ? [low, low + 1, high] : [low, high - 1, high]).map((index) => points[index])
      shape.face(...(side > 0 ? [a, c, b] : [a, b, c]))
      if (isLow) low++
      else high--
    }
  }
  return shape.build()
}

/** The can on a board. All thicknesses are one draw call. */
export const createShelfCan = () => buildCan(SHELF_FACES, FLAT_RIM, PART.flatRim)

/** The can in front of the reader has lips that are real. The lip at the lid belongs to the lid, and the band and the other lip belong to the can. So the two parts together look like the closed can. */
const LID_LIP = SHAPED_RIM.filter(({ x: [share] }) => share === 1)
const CAN_LIP = SHAPED_RIM.filter(({ x: [share] }) => share === 0)
const LID_EDGE = LID_LIP[0]?.inset ?? 0

/** The can without its lid: the rim with the band, the wall inside, and the floor below the reel. */
export const createOpenCan = () => buildCan(
  HAND_FACES,
  [...CAN_LIP, { x: [1, -SEAM_MM], inset: LID_EDGE, side: 0 }],
  PART.shapedRim,
  [
    { ring: { x: [0, 0], inset: CAN_LIP[0]?.inset ?? 0, side: -1 }, side: -1, part: PART.bottom },
    { ring: { x: [0, WALL_MM], inset: WALL_MM, side: 1 }, side: 1, part: PART.bottom },
  ],
  // The upper edge of the wall, and down to the floor.
  [{ rings: [{ x: [1, -SEAM_MM], inset: LID_EDGE, side: 1 }, { x: [1, -SEAM_MM], inset: WALL_MM, side: 1 }, { x: [1, -SEAM_MM], inset: WALL_MM, side: 0 }, { x: [0, WALL_MM], inset: WALL_MM, side: 0 }], out: -1, part: PART.bottom }],
)

const LID_ROLL = LID_LIP.at(-1)?.inset ?? 0
const SKIRT_END = SEAM_MM + LID.skirt

/** The lid: a rolled edge around the lower front with the label, and behind it the wall that goes into the can. */
export const createLid = () => buildCan(HAND_FACES, LID_LIP, PART.shapedRim, [
  { ring: { x: [1, -LID.recess], inset: LID_ROLL + 2.4, side: 1 }, side: 1, part: PART.lid },
  { ring: { x: [1, -SEAM_MM], inset: LID.inset + LID.thick, side: -1 }, side: -1, part: PART.bottom },
], [
  // From the roll down to the front.
  {
    rings: [
      { x: [1, 0], inset: LID_ROLL, side: 1 }, { x: [1, -0.12], inset: LID_ROLL + 0.5, side: 0.75 }, { x: [1, -LID.recess + 0.2], inset: LID_ROLL + 1.1, side: 0.45 },
      { x: [1, -LID.recess], inset: LID_ROLL + 1.7, side: 0.97 }, { x: [1, -LID.recess], inset: LID_ROLL + 2.4, side: 1 },
    ],
    out: -1,
    part: PART.lid,
  },
  { rings: [{ x: [1, -SEAM_MM], inset: LID.inset, side: -1 }, { x: [1, -SEAM_MM], inset: LID_EDGE, side: -1 }], out: 1, part: PART.bottom },
  { rings: [{ x: [1, -SKIRT_END], inset: LID.inset, side: 0 }, { x: [1, -SEAM_MM], inset: LID.inset, side: 0 }], out: 1, part: PART.bottom },
  { rings: [{ x: [1, -SKIRT_END], inset: LID.inset + LID.thick, side: -1 }, { x: [1, -SKIRT_END], inset: LID.inset, side: -1 }], out: 1, part: PART.bottom },
  { rings: [{ x: [1, -SEAM_MM], inset: LID.inset + LID.thick, side: 0 }, { x: [1, -SKIRT_END], inset: LID.inset + LID.thick, side: 0 }], out: -1, part: PART.bottom },
])

type Vector = readonly [number, number, number]
/** A point of a wire: a place on the stand for each axis, as the share of the size of the stand and as millimeters. */
interface Knot { share: Vector; mm: Vector }

/** The radius of a can. */
const RADIUS = 92
const WIRE_SIDES = 8
const BEND_PARTS = 3
/** The thickness of a usual can. It decides only the direction of a wire that isn't straight. */
const USUAL_MM = 34
const USUAL_SIZE: Vector = [USUAL_MM + STAND[1][0] - STAND[0][0], STAND[1][1] - frontFoot(USUAL_MM), STAND[1][2] - STAND[0][2]]
const subtract = (a: Vector, b: Vector): Vector => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const lengthOf = (v: Vector) => Math.hypot(...v)
const unit = (v: Vector): Vector => {
  const length = lengthOf(v) || 1
  return [v[0] / length, v[1] / length, v[2] / length]
}
const cross = (a: Vector, b: Vector): Vector => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const placeOf = ({ share, mm }: Knot): Vector => [share[0] * USUAL_SIZE[0] + mm[0], share[1] * USUAL_SIZE[1] + mm[1], share[2] * USUAL_SIZE[2] + mm[2]]
/** The knot at this distance from one knot on the way to the next one. */
const towards = (from: Knot, to: Knot, distance: number): Knot => {
  const [x, y, z] = unit(subtract(placeOf(to), placeOf(from)))
  return { share: from.share, mm: [from.mm[0] + x * distance, from.mm[1] + y * distance, from.mm[2] + z * distance] }
}

/** Adds a wire with round bends and round ends. */
function addWire(shape: ShapeBuilder, corners: readonly Knot[]) {
  const knots = corners.flatMap((corner, index): Knot[] => {
    const [before, after] = [corners[index - 1], corners[index + 1]]
    if (!before || !after) return [corner]
    const [from, to] = [towards(corner, before, WIRE.bend), towards(corner, after, WIRE.bend)]
    return Array.from({ length: BEND_PARTS + 1 }, (_, part) => {
      const t = part / BEND_PARTS
      const at = (axis: 0 | 1 | 2) => (1 - t) ** 2 * from.mm[axis] + 2 * t * (1 - t) * corner.mm[axis] + t ** 2 * to.mm[axis]
      return { share: corner.share, mm: [at(0), at(1), at(2)] }
    })
  })
  const places = knots.map(placeOf)
  const ringAt = (knot: Knot, along: Vector, radius: number, before: Vector | null, slope = 0) => {
    // Each ring starts at the same side as the one before it, so the wire doesn't twist.
    const guess: Vector = before ?? (Math.abs(along[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])
    const side = unit(cross(cross(along, guess), along))
    const other = cross(along, side)
    const points = Array.from({ length: WIRE_SIDES }, (_, face) => {
      const [cos, sin] = [Math.cos((face / WIRE_SIDES) * 2 * Math.PI), Math.sin((face / WIRE_SIDES) * 2 * Math.PI)]
      const out: Vector = [side[0] * cos + other[0] * sin, side[1] * cos + other[1] * sin, side[2] * cos + other[2] * sin]
      const [x, y, z] = knot.mm
      const flat = Math.sqrt(1 - slope ** 2)
      return shape.point([knot.share[0], knot.share[1], 1 - knot.share[2]], [x + out[0] * radius, y + out[1] * radius, z + out[2] * radius], [out[0] * flat + along[0] * slope, out[1] * flat + along[1] * slope, out[2] * flat + along[2] * slope], PART.wire)
    })
    return { points, side }
  }
  const rings: number[][] = []
  let guess: Vector | null = null
  const add = (knot: Knot, along: Vector, radius: number, slope = 0) => {
    const { points, side } = ringAt(knot, along, radius, guess, slope)
    guess = side
    rings.push(points)
  }
  knots.forEach((knot, index) => {
    const [here, before, after] = [places[index], places[index - 1], places[index + 1]]
    if (!here) return
    const along = unit(subtract(after ?? here, before ?? here))
    const [first, last] = [index === 0, index === knots.length - 1]
    const beside = knots[first ? 1 : index - 1]
    if (first && beside) {
      add(knot, along, WIRE.radius * 0.02, -1)
      add(towards(knot, beside, WIRE.radius), along, WIRE.radius)
    } else if (last && beside) {
      add(towards(knot, beside, WIRE.radius), along, WIRE.radius)
      add(knot, along, WIRE.radius * 0.02, 1)
    } else add(knot, along, WIRE.radius)
  })
  rings.slice(1).forEach((ring, index) => {
    for (let face = 0; face < WIRE_SIDES; face++) {
      const next = (face + 1) % WIRE_SIDES
      const [a = 0, b = 0, c = 0, d = 0] = [rings[index]?.[face], ring[face], ring[next], rings[index]?.[next]]
      shape.face(a, c, b, a, d, c)
    }
  })
}

/** Four wires with two bends each. */
export const STAND_TRIANGLES = 4 * (2 * (BEND_PARTS + 1) + 3) * WIRE_SIDES * 2

/** The height of the middle of the rails, where the round can touches the wire. */
export const railHeight = (radius: number) => radius - Math.sqrt((radius + WIRE.radius) ** 2 - WIRE.rail ** 2)

/**
 * The stand of bent brass wire. Two rails carry the can, and their ends go up before the lid and behind the back, so it can't roll or slide. Two loops go
 * from the rails down to the board. The stand is as wide as the can is thick, so its front end moves with the size.
 */
export function createStand(): BufferGeometry {
  const shape = new ShapeBuilder()
  const [[left, , back], [right, top, front]] = STAND
  const middle = (front - back) / 2
  const rail = railHeight(RADIUS)
  /** `x` is measured from the back of the can, or from the lid when `isAtLid` is true, `y` from the foot of the can, and `across` from its middle. */
  const at = (isAtLid: boolean, x: number, y: number, across: number): Knot => ({ share: [isAtLid ? 1 : 0, 1, 0], mm: [isAtLid ? x - right : x - left, y - top, middle + across] })
  for (const side of [-1, 1]) {
    addWire(shape, [
      at(false, -2.2, top - 3, side * WIRE.rail), at(false, -2.2, rail, side * WIRE.rail),
      at(true, 2.2, rail, side * WIRE.rail), at(true, 2.2, top, side * WIRE.rail),
    ])
  }
  // The loops touch the rails from below, as if they were soldered to them.
  const under = rail - 2 * WIRE.radius + 0.3
  const half = WIRE.rail + 1
  addWire(shape, [at(false, 5, under + 1, -half), at(false, 5, boardBelow(5) + WIRE.radius, -half - 1), at(false, 5, boardBelow(5) + WIRE.radius, half + 1), at(false, 5, under + 1, half)])
  // The foot at the lid is at the lower end of the size of the stand, see `standOf`.
  const foot = (across: number): Knot => ({ share: [1, 0, 0], mm: [-FRONT_FOOT_MM - right, 0, middle + across] })
  addWire(shape, [at(true, -FRONT_FOOT_MM, under + 1, -half), foot(-half - 1), foot(half + 1), at(true, -FRONT_FOOT_MM, under + 1, half)])
  return shape.build()
}
