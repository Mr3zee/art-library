import { BufferAttribute, BufferGeometry } from 'three'
import { HAND_FACES, SEAM_MM, SHELF_FACES, STAND, WALL_MM } from './canForm.ts'

/**
 * The parts of a can for the shader, see `canShader.ts`. On the flat rim, the light makes the lips. The rim of the can in the hand has real ones.
 */
const PART = { flatRim: 0, shapedRim: 0.25, lid: 1, sheet: 1.5, bottom: 2, wire: 4 } as const

/** A ring around the axis: its place along the axis, how far it is below the rim, and how far its normal looks along the axis. */
interface Ring { x: readonly [share: number, offset: number]; inset: number; side: number }

const FLAT_RIM: Ring[] = [{ x: [0, 0], inset: 0, side: 0 }, { x: [1, 0], inset: 0, side: 0 }]
/** The band is 0.5 mm below the lip. */
const LIP: Ring[] = [
  { x: [0, 0], inset: 0.9, side: -1 }, { x: [0, 0.35], inset: 0.25, side: -0.7 }, { x: [0, 0.9], inset: 0, side: 0 },
  { x: [0, 1.5], inset: 0.25, side: 0.7 }, { x: [0, 1.7], inset: 0.5, side: 0 },
]
const SHAPED_RIM: Ring[] = [...LIP, ...LIP.map(({ x, inset, side }): Ring => ({ x: [1, -x[1]], inset, side: -side })).reverse()]

/** Points in the coordinates of an item: each one has a share of the size of the item (`anchor`) and a distance in millimeters (`position`). */
class ShapeBuilder {
  private readonly anchors: number[] = []
  private readonly offsets: number[] = []
  private readonly normals: number[] = []
  private readonly parts: number[] = []
  private readonly indices: number[] = []

  point(anchor: readonly [number, number, number], offset: readonly [number, number, number], normal: readonly [number, number, number], part: number, angle = 0): number {
    this.anchors.push(...anchor, 0)
    this.offsets.push(...offset)
    this.normals.push(...normal)
    this.parts.push(part, 1, angle)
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

/** @param inner rings of the wall inside, from its upper edge to the floor. Their normals look to the axis. */
function buildCan(faces: { front: number; back: number }, rings: readonly Ring[], rimPart: number, ends?: readonly Face[], inner: readonly Ring[] = []): BufferGeometry {
  const shape = new ShapeBuilder()
  const angles = anglesOf(faces)
  const pointAt = (x: Ring['x'], angle: number, inset: number, normal: readonly [number, number, number], part: number) => {
    const [up, out] = [Math.sin(angle), Math.cos(angle)]
    return shape.point([x[0], (1 + up) / 2, (1 - out) / 2], [x[1], -inset * up, -inset * out], normal, part, angle)
  }
  for (const [profile, out, part] of [[rings, 1, rimPart], [inner, -1, PART.bottom]] as const) {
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

/** The can in front of the reader has lips that are real. */
export const createHandCan = () => buildCan(HAND_FACES, SHAPED_RIM, PART.shapedRim)

/** The lip at the lid belongs to the lid, and the band and the other lip belong to the can. So the two parts together look like the closed can. */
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
  [{ x: [1, -SEAM_MM], inset: LID_EDGE, side: 1 }, { x: [1, -SEAM_MM], inset: WALL_MM, side: 1 }, { x: [1, -SEAM_MM], inset: WALL_MM, side: 0 }, { x: [0, WALL_MM], inset: WALL_MM, side: 0 }],
)

/** The lid: the poster on its front, the lip, and the flat tin of its back. */
export const createLid = () => buildCan(HAND_FACES, LID_LIP, PART.shapedRim, [
  { ring: { x: [1, 0], inset: LID_LIP.at(-1)?.inset ?? 0, side: 1 }, side: 1, part: PART.lid },
  { ring: { x: [1, -SEAM_MM], inset: LID_EDGE, side: -1 }, side: -1, part: PART.bottom },
])

type Bar = readonly [low: readonly [number, number, number], high: readonly [number, number, number]]

/** The stand is as wide as the can is thick, so its bars at the lid move with the size. */
export function createStand(): BufferGeometry {
  const shape = new ShapeBuilder()
  const [[left, bottom, back], [right, top, front]] = STAND
  const [width, height, depth] = [-left, top - bottom, front - back]
  const middle = depth / 2
  /** `width` and more is measured from the lid. */
  const bars: Bar[] = [
    // Two rails, where the round can lies.
    ...[2, depth - 5].map((z): Bar => [[0, 0, z], [width + right, 8, z + 3]]),
    [[0, 0, 5], [3, 3, depth - 5]],
    [[width + right - 3, 0, 5], [width + right, 3, depth - 5]],
    [[0, 3, middle - 1.5], [3, height, middle + 1.5]],
  ]
  for (const [low, high] of bars) for (const axis of [0, 1, 2] as const) for (const side of [0, 1] as const) {
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]
    const corners = ([[0, 0], [1, 0], [1, 1], [0, 1]] as const).map(([a, b]) => {
      const at = [0, 0, 0]
      at[axis] = (side ? high : low)[axis]
      at[u] = (a ? high : low)[u] ?? 0
      at[v] = (b ? high : low)[v] ?? 0
      const [x = 0, y = 0, z = 0] = at
      const isAtLid = x >= width
      const normal: [number, number, number] = [0, 0, 0]
      normal[axis] = side ? 1 : -1
      return shape.point([isAtLid ? 1 : 0, 0, 1], [isAtLid ? x - width - right : x, y, z], normal, PART.wire)
    })
    const [a = 0, b = 0, c = 0, d = 0] = corners
    shape.face(...(side ? [a, b, c, a, c, d] : [a, c, b, a, d, c]))
  }
  return shape.build()
}

/** A flat sheet that has the size of its instance. Its front looks along the axis of the can, and it shows the complete picture. */
export function createSheet(): BufferGeometry {
  const shape = new ShapeBuilder()
  for (const side of [1, -1] as const) {
    const [a, b, c, d] = ([[0, 0], [0, 1], [1, 1], [1, 0]] as const).map(([z, y]) => shape.point([side > 0 ? 1 : 0, y, z], [0, 0, 0], [side, 0, 0], side > 0 ? PART.sheet : PART.bottom)) as [number, number, number, number]
    shape.face(...(side > 0 ? [a, c, b, a, d, c] : [a, b, c, a, c, d]))
  }
  return shape.build()
}
