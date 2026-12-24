import { BufferAttribute, BufferGeometry } from 'three'
import type { Binding } from '../../src/world/books/caseGeometry.ts'
import { OPTIONS } from './options.ts'

export * from '../../src/world/books/caseGeometry.ts'

/**
 * A can in the coordinates of a book: X goes from the back to the lid, Y goes up, and the front of the rim is at Z = 0. A point has a share of the
 * size (`anchor`) and a distance (`position`), so all thicknesses are one draw call. `part` is the zone, 1, and the angle from the front.
 */
export const ZONE = { rim: 0, shapedRim: 0.25, lid: 1, floor: 2, fin: 4 } as const

/** A ring around the axis: its place along the axis, how far it is below the rim, and how far its normal looks along the axis. */
interface Ring { x: readonly [share: number, offset: number]; inset: number; side: number }

const RIM_1: Ring[] = [{ x: [0, 0], inset: 0, side: 0 }, { x: [1, 0], inset: 0, side: 0 }]
/** The lip is 1.8 mm wide, and the band is 0.5 mm below it. */
const LIP: Ring[] = [
  { x: [0, 0], inset: 0.9, side: -1 }, { x: [0, 0.35], inset: 0.25, side: -0.7 }, { x: [0, 0.9], inset: 0, side: 0 },
  { x: [0, 1.5], inset: 0.25, side: 0.7 }, { x: [0, 1.7], inset: 0.5, side: 0 },
]
const mirrored = LIP.map(({ x, inset, side }): Ring => ({ x: [1, -x[1]], inset, side: -side })).reverse()
const RIM_5: Ring[] = [
  { x: [0, 0], inset: 0.7, side: -0.8 }, { x: [0, 0.9], inset: 0, side: 0 }, { x: [0, 1.7], inset: 0.5, side: 0 },
  { x: [1, -1.7], inset: 0.5, side: 0 }, { x: [1, -0.9], inset: 0, side: 0 }, { x: [1, 0], inset: 0.7, side: 0.8 },
]
const RIM_9: Ring[] = [...LIP, ...mirrored]

/** The angles from the front, from the lower back point over the front to the same point. The back half is hidden in the cabinet, so it has fewer parts. */
export function anglesOf(front: number, back: number): number[] {
  const half = Array.from({ length: back / 2 }, (_, index) => -Math.PI + (index / (back / 2)) * (Math.PI / 2))
  const middle = Array.from({ length: front + 1 }, (_, index) => -Math.PI / 2 + (index / front) * Math.PI)
  return [...half, ...middle, ...half.map((angle) => -angle).reverse()]
}

export class CanBuilder {
  private readonly anchors: number[] = []
  private readonly offsets: number[] = []
  private readonly normals: number[] = []
  private readonly parts: number[] = []
  private readonly indices: number[] = []

  private point(x: readonly [number, number], angle: number, inset: number, normal: readonly [number, number, number], zone: number) {
    const [up, out] = [Math.sin(angle), Math.cos(angle)]
    this.anchors.push(x[0], (1 + up) / 2, (1 - out) / 2, 0)
    this.offsets.push(x[1], -inset * up, -inset * out)
    this.normals.push(...normal)
    this.parts.push(zone, 1, angle)
    return this.anchors.length / 4 - 1
  }

  rim(angles: readonly number[], rings: readonly Ring[]) {
    const zone = rings.length > 2 ? ZONE.shapedRim : ZONE.rim
    const rows = rings.map(({ x, inset, side }) => angles.map((angle) => {
      const flat = Math.sqrt(1 - side * side)
      return this.point(x, angle, inset, [side, Math.sin(angle) * flat, Math.cos(angle) * flat], zone)
    }))
    for (let ring = 0; ring + 1 < rows.length; ring++) for (let index = 0; index + 1 < angles.length; index++) {
      const [a, b, c, d] = [rows[ring]?.[index] ?? 0, rows[ring + 1]?.[index] ?? 0, rows[ring + 1]?.[index + 1] ?? 0, rows[ring]?.[index + 1] ?? 0]
      this.indices.push(a, b, c, a, c, d)
    }
    return this
  }

  /** A round face. A strip from corner to corner has less thin triangles than a fan. */
  face(angles: readonly number[], x: readonly [number, number], inset: number, side: 1 | -1, zone: number) {
    const points = angles.slice(0, -1).map((angle) => this.point(x, angle, inset, [side, 0, 0], zone))
    let [low, high] = [0, points.length - 1]
    for (let isLow = true; high - low > 1; isLow = !isLow) {
      const corner = isLow ? [low, low + 1, high] : [low, high - 1, high]
      const [a, b, c] = corner.map((index) => points[index] ?? 0) as [number, number, number]
      this.indices.push(...(side > 0 ? [a, c, b] : [a, b, c]))
      if (isLow) low++
      else high--
    }
    return this
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.offsets), 3))
    geometry.setAttribute('anchor', new BufferAttribute(new Float32Array(this.anchors), 4))
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3))
    geometry.setAttribute('part', new BufferAttribute(new Float32Array(this.parts), 3))
    geometry.setIndex(this.indices)
    return geometry
  }
}

const profileOf = (count: number) => (count >= 9 ? RIM_9 : count >= 5 ? RIM_5 : RIM_1)
const insetOf = (rings: readonly Ring[]) => rings[0]?.inset ?? 0

type Shape = Pick<typeof OPTIONS, 'front' | 'back' | 'profile'>

export function createCan({ front, back, profile }: Shape = OPTIONS): BufferGeometry {
  const angles = anglesOf(front, back)
  const rings = profileOf(profile)
  return new CanBuilder().rim(angles, rings).face(angles, [0, 0], insetOf(rings), -1, ZONE.floor).face(angles, [1, 0], insetOf(rings), 1, ZONE.lid).build()
}

/** A prism that only the light sees. */
export const createShade = () => createCan({ front: 8, back: 4, profile: 1 })

/** The can in the hand of the reader is large and shows its lid, so it has round edges on all sides. */
export function createCase(_: Binding, parts: 'whole' | 'without-front' | 'front'): BufferGeometry {
  const angles = anglesOf(72, 72)
  const builder = new CanBuilder()
  if (parts === 'whole') return createCan({ front: 72, back: 72, profile: 9 })
  if (parts === 'front') {
    return builder.rim(angles, [{ x: [1, -7], inset: 0, side: 0 }, ...mirrored]).face(angles, [1, 0], 0.9, 1, ZONE.lid).face(angles, [1, -7], 0, -1, ZONE.floor).build()
  }
  return builder.rim(angles, [...LIP, { x: [1, -7.2], inset: 0.5, side: 0 }]).face(angles, [0, 0], 0.9, -1, ZONE.floor).face(angles, [1, -7.2], 0.5, 1, ZONE.floor).build()
}

/** A can has no pages and no ribbon. */
function createNothing(): BufferGeometry {
  const geometry = new BufferGeometry()
  for (const [name, size] of [['position', 3], ['anchor', 4], ['normal', 3], ['part', 3]] as const) geometry.setAttribute(name, new BufferAttribute(new Float32Array(size), size))
  geometry.setIndex([])
  return geometry
}
export const createPages = createNothing
export const createRibbon = createNothing

/** The separator: a thin plate with a round upper front corner. Its size is the size of its instance. */
export function createFin(): BufferGeometry {
  const geometry = new BufferGeometry()
  const [anchors, offsets, normals, parts, indices]: [number[], number[], number[], number[], number[]] = [[], [], [], [], []]
  const round = 54
  const outline = [
    { y: 0, z: 1, dy: 0, dz: 0, ny: 0, nz: -1 }, { y: 1, z: 1, dy: 0, dz: 0, ny: 1, nz: 0 },
    ...Array.from({ length: 9 }, (_, step) => {
      const angle = (step / 8) * (Math.PI / 2)
      return { y: 1, z: 0, dy: -round * (1 - Math.cos(angle)), dz: -round * (1 - Math.sin(angle)), ny: Math.cos(angle), nz: Math.sin(angle) }
    }),
    { y: 0, z: 0, dy: 0, dz: 0, ny: 0, nz: 1 },
  ]
  const add = (x: number, { y, z, dy, dz }: (typeof outline)[number], normal: number[]) => {
    anchors.push(x, y, z, 0); offsets.push(0, dy, dz); normals.push(...normal); parts.push(ZONE.fin, 1, 0)
    return anchors.length / 4 - 1
  }
  for (const [x, side] of [[0, -1], [1, 1]] as const) {
    const corners = outline.map((each) => add(x, each, [side, 0, 0]))
    for (let index = 1; index + 1 < corners.length; index++) {
      const [a, b, c] = [corners[0] ?? 0, corners[index] ?? 0, corners[index + 1] ?? 0]
      indices.push(...(side > 0 ? [a, b, c] : [a, c, b]))
    }
  }
  const edge = outline.map((each) => [0, 1].map((x) => add(x, each, [x ? 0.6 : -0.6, each.ny * 0.8, each.nz * 0.8])))
  for (let index = 1; index + 1 < edge.length; index++) {
    const [[a = 0, b = 0] = [], [c = 0, d = 0] = []] = [edge[index], edge[index + 1]]
    indices.push(a, d, b, a, c, d)
  }
  for (const [name, values, size] of [['position', offsets, 3], ['anchor', anchors, 4], ['normal', normals, 3], ['part', parts, 3]] as const) geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size))
  geometry.setIndex(indices)
  return geometry
}
