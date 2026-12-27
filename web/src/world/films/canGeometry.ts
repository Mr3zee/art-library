import { BufferAttribute, BufferGeometry, Vector3 } from 'three'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { addSolder, addWire } from '../objects/wire.ts'
import { FRONT_FOOT_MM, frontFoot, HAND_FACES, LID, SEAM_MM, SHELF_FACES, STAND, WALL_MM, WIRE } from './canForm.ts'

/**
 * The parts of a can for the shader, see `canShader.ts`. On the flat rim, the light makes the lips. The rim of the can in the hand has real ones.
 */
const PART = { flatRim: 0, shapedRim: 0.25, lid: 1, bottom: 2, wire: 4 } as const

/** A ring around the axis: its place along the axis, how far it is below the rim, and how far its normal looks along the axis. */
interface Ring { x: readonly [share: number, offset: number]; inset: number; side: number }
const atBack = (offset: number, inset: number, side: number): Ring => ({ x: [0, offset], inset, side })
const atLid = (offset: number, inset: number, side: number): Ring => ({ x: [1, offset], inset, side })

const FLAT_RIM: Ring[] = [atBack(0, 0, 0), atLid(0, 0, 0)]
/** The band is 0.5 mm below the lip. */
const LIP: Ring[] = [
  atBack(0, 0.9, -1), atBack(0.35, 0.25, -0.7), atBack(0.9, 0, 0),
  atBack(1.5, 0.25, 0.7), atBack(1.7, 0.5, 0),
]
const SHAPED_RIM: Ring[] = [...LIP, ...LIP.map(({ x, inset, side }) => atLid(-x[1], inset, -side)).reverse()]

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

/** A round face across the axis of the can. Its edge is at the ring, and it looks to the side of the ring. */
type Face = readonly [ring: Ring, part: number]

/** One more surface around the axis. `out` is 1 when it looks away from the axis, and -1 when it looks to it. */
type Wall = readonly [out: 1 | -1, part: number, ...rings: Ring[]]

function buildCan(faces: { front: number; back: number }, rings: readonly Ring[], rimPart: number, ends?: readonly Face[], walls: readonly Wall[] = []): BufferGeometry {
  const shape = new ShapeBuilder()
  const angles = anglesOf(faces)
  const pointAt = (x: Ring['x'], angle: number, inset: number, normal: readonly [number, number, number], part: number) => {
    const [up, out] = [Math.sin(angle), Math.cos(angle)]
    return shape.point([x[0], (1 + up) / 2, (1 - out) / 2], [x[1], -inset * up, -inset * out], normal, part, angle)
  }
  for (const [out, part, ...profile] of [[1, rimPart, ...rings], ...walls] as const) {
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
  const closed: readonly Face[] = [[atBack(0, inset, -1), PART.bottom], [atLid(0, inset, 1), PART.lid]]
  for (const [{ x, inset: edge, side }, part] of ends ?? closed) {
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
  [...CAN_LIP, atLid(-SEAM_MM, LID_EDGE, 0)],
  PART.shapedRim,
  [
    [atBack(0, CAN_LIP[0]?.inset ?? 0, -1), PART.bottom],
    [atBack(WALL_MM, WALL_MM, 1), PART.bottom],
  ],
  // The upper edge of the wall, and down to the floor.
  [[-1, PART.bottom, atLid(-SEAM_MM, LID_EDGE, 1), atLid(-SEAM_MM, WALL_MM, 1), atLid(-SEAM_MM, WALL_MM, 0), atBack(WALL_MM, WALL_MM, 0)]],
)

const LID_ROLL = LID_LIP.at(-1)?.inset ?? 0
const SKIRT_END = SEAM_MM + LID.skirt

/** The lid: a rolled edge around the lower front with the label, and behind it the wall that goes into the can. */
export const createLid = () => buildCan(HAND_FACES, LID_LIP, PART.shapedRim, [
  [atLid(-LID.recess, LID_ROLL + 2.4, 1), PART.lid],
  [atLid(-SEAM_MM, LID.inset + LID.thick, -1), PART.bottom],
], [
  // From the roll down to the front.
  [-1, PART.lid, atLid(0, LID_ROLL, 1), atLid(-0.12, LID_ROLL + 0.5, 0.75), atLid(-LID.recess + 0.2, LID_ROLL + 1.1, 0.45), atLid(-LID.recess, LID_ROLL + 1.7, 0.97), atLid(-LID.recess, LID_ROLL + 2.4, 1)],
  [1, PART.bottom, atLid(-SEAM_MM, LID.inset, -1), atLid(-SEAM_MM, LID_EDGE, -1)],
  [1, PART.bottom, atLid(-SKIRT_END, LID.inset, 0), atLid(-SEAM_MM, LID.inset, 0)],
  [1, PART.bottom, atLid(-SKIRT_END, LID.inset + LID.thick, -1), atLid(-SKIRT_END, LID.inset, -1)],
  [-1, PART.bottom, atLid(-SEAM_MM, LID.inset + LID.thick, 0), atLid(-SKIRT_END, LID.inset + LID.thick, 0)],
])

/** The radius of a can. */
const RADIUS = 92
/** The thickness of a usual can. The stand gets its form for this can, and then its front end moves with the size. */
const USUAL_MM = 34
/** Four wires with two bends each, and four drops of solder. */
export const STAND_TRIANGLES = 1920

/** The height of the middle of the rails, where the round can touches the wire. */
export const railHeight = (radius: number) => radius - Math.sqrt((radius + WIRE.radius) ** 2 - WIRE.rail ** 2)

/**
 * The stand of bent brass wire. Two rails carry the can, and their ends go up before the lid and behind the back, so it can't roll or slide. Two loops go
 * from the rails down to the board, which is lower at the lid. They are soldered to the rails.
 */
export function createStand(): BufferGeometry {
  const [[left, , back], [right, top, front]] = STAND
  const [from, to] = [-1, 1].map((side) => (front + back) / 2 + side * WIRE.rail) as [number, number]
  const rail = railHeight(RADIUS)
  // The ends of the loops are inside of the rails, and a drop of solder is around each joint.
  const under = rail - 0.3
  const brass = new SolidBuilder()
  const wire = (points: readonly (readonly [number, number, number])[]) => { addWire(brass, points, WIRE.radius, WIRE.bend) }
  for (const side of [from, to]) wire([[-2.2, top - 3, side], [-2.2, rail, side], [USUAL_MM + 2.2, rail, side], [USUAL_MM + 2.2, top, side]])
  const foot = frontFoot(USUAL_MM)
  // The two loops are at the same distance from the back and from the lid.
  for (const thick of [2 * FRONT_FOOT_MM, USUAL_MM]) {
    const [x, floor] = [thick - FRONT_FOOT_MM, frontFoot(thick)]
    wire([[x, under, from], [x, floor, from], [x, floor, to], [x, under, to]])
    addSolder(brass, [[x, rail - WIRE.solder.below, from], [x, rail - WIRE.solder.below, to]], WIRE.solder.radius)
  }
  // The place of each point in parts of the size: the lid, and the foot below it, move with the thickness of the can.
  const shape = new ShapeBuilder()
  const built = brass.build()
  const read = (name: string, index: number) => new Vector3().fromBufferAttribute(built.getAttribute(name), index)
  for (let index = 0; index < built.getAttribute('position').count; index++) {
    const { x, y, z } = read('position', index)
    const isAtLid = x > USUAL_MM / 2
    const isFoot = isAtLid && y < (foot + under) / 2
    shape.point([isAtLid ? 1 : 0, isFoot ? 0 : 1, 0], [x - (isAtLid ? USUAL_MM + right : left), y - (isFoot ? foot : top), z - front], read('normal', index).toArray(), PART.wire)
  }
  shape.face(...(built.getIndex()?.array ?? []))
  built.dispose()
  return shape.build()
}
