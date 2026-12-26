import { BufferAttribute, BufferGeometry } from 'three'
import { ACROSS_PAGE, gutterAt } from './bookForm.ts'

/**
 * The parts of a book as geometry that fits each size. A point has a share of the size of the book (`anchor`) and
 * a fixed distance in millimeters (`position`), so the thickness of the boards and the width of the hinge are the
 * same for a thin and for a thick book, and all books of one binding are one draw call.
 *
 * In a book, X goes from the back cover to the front cover, Y goes up, and the spine is at Z = 0. The pages are
 * behind it.
 */
export type Binding = 'CLOTH' | 'PAPER' | 'LEATHER'

/**
 * A `mark` is a thin thing on the front of an item. Its number is far from the other ones: at the outline of a narrow triangle between two parts, the
 * graphics card extends their numbers past the larger one.
 */
export const PART = { spine: 0, front: 1, back: 2, edge: 3, mark: 1000 } as const

/** The thickness of the cover, and how far it stands out over the pages. */
export const BOARD_MM: Record<Binding, number> = { CLOTH: 2.4, LEATHER: 2.4, PAPER: 0.7 }
export const OVERHANG_MM: Record<Binding, number> = { CLOTH: 3, LEATHER: 3, PAPER: 0.15 }
/** The depth of the curve of the spine, in parts of the thickness. */
export const CURVE: Record<Binding, number> = { CLOTH: 0.15, LEATHER: 0.19, PAPER: 0.025 }
/** The spine of a bound book is narrower than its boards on each side, so the reader sees the joint and the shoulder of the board beside it. */
export const SHOULDER_MM: Record<Binding, number> = { CLOTH: 1.1, LEATHER: 1.1, PAPER: 0 }
/** The radius of the corners of the boards. */
export const CORNER_MM: Record<Binding, number> = { CLOTH: 1.8, LEATHER: 2.2, PAPER: 0.5 }
/** The deepest line of the joint, from the end of the spine. The shader has a shadow there. */
export const JOINT_MM: Record<Binding, number> = { CLOTH: 3.8, LEATHER: 3.8, PAPER: 6 }

/** The triangles of one book, for the budget of its room. */
export const TRIANGLES = { CLOTH: 612, PAPER: 360, LEATHER: 1284, block: 44, headRibbon: 26, frontRibbon: 22 }

interface OutlinePoint {
  /** x = share * thickness + offset */
  x: readonly [share: number, offset: number]
  /** z = -(share of the width) - (share of the thickness) + offset */
  z: readonly [width: number, thickness: number, offset: number]
  normal: readonly [x: number, z: number]
  part: number
  /** The length of the curve of the spine from its middle, in parts of the thickness. */
  arc: number
}

interface Ring {
  y: readonly [share: number, offset: number]
  /** Moves the outline inside. */
  inset: number
  /** The part of the normal that goes up. */
  up: number
  /** Moves only the spine to the outside, for a raised band. */
  band: number
  isOfBand?: true
  /** Moves the edge that opens to the spine, for the round corner of the board. */
  corner?: number
  /** The inner side of the cover boards, above the pages. */
  isInside?: boolean
}

/** The places of the raised bands of a leather spine, in parts of the height. */
export const BANDS = [0.1, 0.2, 0.8, 0.9] as const

export function createCase(binding: Binding, parts: 'whole' | 'without-front' | 'front'): BufferGeometry {
  const all = createRings(binding)
  // A loose cover has its own inner side.
  const rings = parts === 'front' ? all.filter((ring) => !ring.isInside).map((ring) => ({ ...ring, inset: ring.inset * 0.5 })) : all
  const builder = new CaseBuilder()
  if (parts === 'front') builder.sweep(outlineOfFront(binding, true), rings)
  else {
    const back = outlineOfFront(binding, false).map(mirror).reverse()
    const outline = [...back, ...outlineOfSpine(binding)]
    if (parts === 'whole') outline.push(...outlineOfFront(binding, false))
    builder.sweep(outline, rings)
  }
  return builder.build()
}

function mirror(point: OutlinePoint): OutlinePoint {
  return {
    ...point,
    x: [1 - point.x[0], -point.x[1]],
    normal: [-point.normal[0], point.normal[1]],
    part: point.part === PART.front ? PART.back : point.part,
  }
}

function outlineOfSpine(binding: Binding): OutlinePoint[] {
  const curve = CURVE[binding]
  const shoulder = SHOULDER_MM[binding]
  const half = 0.5
  const radius = (half * half + curve * curve) / (2 * curve)
  const reach = Math.asin(half / radius)
  const steps = binding === 'PAPER' ? 4 : 12
  return Array.from({ length: steps + 1 }, (_, index) => {
    const angle = (index / steps) * 2 * reach - reach
    const sin = Math.sin(angle)
    const cos = Math.cos(angle)
    // The corner of a paperback is a small round fold.
    const isEnd = index === 0 || index === steps
    const turn = binding === 'PAPER' && isEnd ? Math.sign(sin) * 0.6 : sin
    return {
      x: [0.5 + sin * radius, -2 * sin * radius * shoulder],
      z: [0, radius * (1 - cos), 0],
      normal: [turn, Math.sqrt(1 - turn * turn)],
      part: PART.spine,
      arc: angle * radius,
    } satisfies OutlinePoint
  })
}

/** From the spine to the edge of the front cover. */
function outlineOfFront(binding: Binding, isLoose: boolean): OutlinePoint[] {
  const curve = CURVE[binding]
  const board = BOARD_MM[binding]
  const point = (offset: number, z: number, normal: readonly [number, number], part: number = PART.front): OutlinePoint => ({
    x: [1, offset],
    z: [0, curve, z],
    normal,
    part,
    arc: 0,
  })
  const edge = (offset: number, z: number, normal: readonly [number, number], part: number = PART.edge): OutlinePoint => ({
    x: [1, offset],
    z: [1, 0, z],
    normal,
    part,
    arc: 0,
  })
  /** Where the inner side of a loose cover starts. */
  const start = binding === 'PAPER' ? -0.8 : -1.6
  return [
    ...(isLoose ? [point(-board, start, [0, 1], PART.edge)] : []),
    ...(binding === 'PAPER' ? foldOfPaper(point) : jointOfBoard(point)).slice(isLoose && binding !== 'PAPER' ? 2 : 0),
    edge(0, binding === 'PAPER' ? 0.3 : 0.9, [1, 0], PART.front),
    ...(binding === 'PAPER' ? [edge(-0.2, 0, [0.7, -0.7])] : [edge(-0.3, 0.25, [0.75, -0.66]), edge(-0.8, 0, [0.2, -0.98])]),
    edge(-board, 0, [0, -1]),
    ...(isLoose ? [edge(-board, 0.05, [-1, 0]), point(-board, start, [-1, 0], PART.edge)] : []),
  ]
}

type PointOf = (offset: number, z: number, normal: readonly [number, number]) => OutlinePoint

/** The cloth goes from the spine down into the joint, and up over the shoulder of the board. The shoulder looks to the reader. */
const jointOfBoard = (point: PointOf): OutlinePoint[] => [
  point(-1.15, -0.5, [0.94, 0.34]),
  point(-1.7, -2.2, [0.95, -0.31]),
  point(-2.1, -3.8, [1, 0]),
  point(-1.6, -5.5, [0.92, 0.39]),
  point(-0.4, -6.4, [0.62, 0.78]),
  point(0, -7.3, [0.95, 0.31]),
  point(0, -8.4, [1, 0]),
]

/** The cover of a paperback has a pressed line, where it opens. */
const foldOfPaper = (point: PointOf): OutlinePoint[] => [
  point(0, -0.6, [0.95, 0.3]),
  point(0, -5.1, [0.97, -0.24]),
  point(-0.18, -6, [1, 0]),
  point(0, -6.9, [0.97, 0.24]),
  point(0, -8, [1, 0]),
]

function createRings(binding: Binding): Ring[] {
  const board = BOARD_MM[binding]
  const round = Math.min(0.7, board * 0.4)
  const radius = CORNER_MM[binding]
  const corner = radius - Math.sqrt(Math.max(0, radius * radius - (radius - round) ** 2))
  const rings: Ring[] = [
    { y: [0, OVERHANG_MM[binding] + 1], inset: board, up: 0, band: 0, isInside: true },
    { y: [0, 0], inset: board, up: -1, band: 0, corner: radius },
    { y: [0, 0], inset: round, up: -1, band: 0, corner: radius },
    { y: [0, round], inset: 0, up: -0.25, band: 0, corner },
    { y: [0, round + 1.5], inset: 0, up: 0, band: 0 },
  ]
  if (binding === 'LEATHER') {
    for (const band of BANDS) {
      rings.push(
        { y: [band, -3.4], inset: 0, up: 0, band: 0, isOfBand: true },
        { y: [band, -2], inset: 0, up: -0.75, band: 0.7, isOfBand: true },
        { y: [band, -0.6], inset: 0, up: -0.2, band: 1.7, isOfBand: true },
        { y: [band, 0.6], inset: 0, up: 0.2, band: 1.7, isOfBand: true },
        { y: [band, 2], inset: 0, up: 0.75, band: 0.7, isOfBand: true },
        { y: [band, 3.4], inset: 0, up: 0, band: 0, isOfBand: true },
      )
    }
  }
  rings.push(
    { y: [1, -round - 1.5], inset: 0, up: 0, band: 0 },
    { y: [1, -round], inset: 0, up: 0.25, band: 0, corner },
    { y: [1, 0], inset: round, up: 1, band: 0, corner: radius },
    { y: [1, 0], inset: board, up: 1, band: 0, corner: radius },
    { y: [1, -OVERHANG_MM[binding] - 1], inset: board, up: 0, band: 0, isInside: true },
  )
  return rings
}

class CaseBuilder {
  private readonly anchors: number[] = []
  private readonly offsets: number[] = []
  private readonly normals: number[] = []
  private readonly parts: number[] = []
  /** On a shelf, the spine covers the rest of the book. With the spine first, the graphics card computes no light for the hidden parts. */
  private readonly spine: number[] = []
  private readonly rest: number[] = []

  /** The raised bands are only on the spine and on the first line beside it. So the boards have only the rings of their own form. */
  sweep(outline: OutlinePoint[], rings: Ring[]) {
    const first = outline.findIndex(({ part }) => part === PART.spine)
    const last = outline.findLastIndex(({ part }) => part === PART.spine)
    const plain = rings.filter(({ isOfBand }) => !isOfBand)
    if (first < 0) this.patch(outline, plain)
    else {
      this.patch(outline.slice(Math.max(0, first - 1), last + 2), rings)
      this.patch(outline.slice(0, first), plain)
      this.patch(outline.slice(last + 1), plain)
    }
  }

  private patch(outline: OutlinePoint[], rings: Ring[]) {
    const start = this.offsets.length / 3
    for (const ring of rings) {
      for (const point of outline) {
        const [nx, nz] = point.normal
        const isSpine = point.part === PART.spine
        const out = -ring.inset
        // A band stands out to the reader, and not into the next book.
        const band = isSpine ? ring.band : 0
        const up = isSpine || ring.band === 0 ? ring.up : 0
        const side = Math.sqrt(Math.max(0, 1 - up * up)) * (ring.isInside ? -1 : 1)
        const corner = point.z[0] === 1 ? (ring.corner ?? 0) : 0
        this.anchors.push(point.x[0], ring.y[0], point.z[0], point.z[1])
        this.offsets.push(point.x[1] + nx * out, ring.y[1], point.z[2] + nz * (out + band) + corner)
        this.normals.push(nx * side, up, nz * side)
        this.parts.push(point.part, 1, point.arc)
      }
    }
    for (let ring = 0; ring + 1 < rings.length; ring++) {
      for (let index = 0; index + 1 < outline.length; index++) {
        const isSpine = outline[index]?.part === PART.spine && outline[index + 1]?.part === PART.spine
        const a = start + ring * outline.length + index
        const c = a + outline.length
        ;(isSpine ? this.spine : this.rest).push(a, a + 1, c + 1, a, c + 1, c)
      }
    }
  }

  build(): BufferGeometry {
    return toGeometry(this.anchors, this.offsets, this.normals, this.parts, [...this.spine, ...this.rest])
  }
}

function toGeometry(anchors: number[], offsets: number[], normals: number[], parts: number[], indices: number[]) {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(offsets), 3))
  geometry.setAttribute('anchor', new BufferAttribute(new Float32Array(anchors), 4))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('part', new BufferAttribute(new Float32Array(parts), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array((offsets.length / 3) * 2), 2))
  geometry.setIndex(indices)
  return geometry
}

/** The box of the pages. The shader takes the distances to the covers from the size of the instance. */
export const createPages = (): BufferGeometry => createBox(PART.edge)

/** The hollow of the edge that opens. It has the depth of the curve of the spine, because the binder rounds both together. */
const HOLLOW = 0.8 * CURVE.CLOTH
/** The band of silk at both ends of the spine, over the edge of the pages. A paperback has none, so the shader takes it flat (`traits.y`). */
const HEADBAND = [[0, 0.1], [0.85, -0.35], [1.15, -1.3], [0.7, -2.2], [0, -2.6]] as const

/** The pages of a book, with the hollow of the edge that opens and the two headbands. */
export function createBlock(): BufferGeometry {
  const [anchors, offsets, normals, parts, indices]: [number[], number[], number[], number[], number[]] = [[], [], [], [], []]
  type Corner = readonly [x: number, y: number, z: number, hollow: number, up: number, out: number]
  const face = (corners: readonly (readonly [Corner, normal: readonly [number, number, number]])[]) => {
    const start = offsets.length / 3
    for (const [[x, y, z, hollow, up, out], normal] of corners) {
      anchors.push(x, y, z, -hollow)
      offsets.push(0, up, out)
      normals.push(...normal)
      parts.push(PART.edge, 1, 0)
    }
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
  const steps = 4
  const deepAt = (x: number) => HOLLOW * (1 - (2 * x - 1) ** 2)
  const edge = (x: number, y: number): Corner => [x, y, 1, deepAt(x), 0, 0]
  const plain = (x: number, y: number, z: number): Corner => [x, y, z, 0, 0, 0]
  for (let step = 0; step < steps; step++) {
    const [a, b] = [step / steps, (step + 1) / steps]
    const slopeAt = (x: number): [number, number, number] => {
      const slope = HOLLOW * 4 * (1 - 2 * x)
      return [slope / Math.hypot(slope, 1), 0, -1 / Math.hypot(slope, 1)]
    }
    face([plain(a, 1, 0), plain(b, 1, 0), edge(b, 1), edge(a, 1)].map((corner) => [corner, [0, 1, 0]] as const))
    face([edge(a, 0), edge(b, 0), plain(b, 0, 0), plain(a, 0, 0)].map((corner) => [corner, [0, -1, 0]] as const))
    face([[edge(b, 0), slopeAt(b)], [edge(a, 0), slopeAt(a)], [edge(a, 1), slopeAt(a)], [edge(b, 1), slopeAt(b)]])
  }
  face([plain(1, 0, 0), plain(1, 0, 1), plain(1, 1, 1), plain(1, 1, 0)].map((corner) => [corner, [1, 0, 0]] as const))
  face([plain(0, 0, 1), plain(0, 0, 0), plain(0, 1, 0), plain(0, 1, 1)].map((corner) => [corner, [-1, 0, 0]] as const))
  for (const [y, side] of [[1, 1], [0, -1]] as const) {
    for (let step = 0; step + 1 < HEADBAND.length; step++) {
      const at = (index: number, x: number) => {
        const [up, out] = HEADBAND[index] ?? HEADBAND[0]
        const [high, far] = [up - 0.1, out + 1.25]
        const length = Math.hypot(high, far) || 1
        return [[x, y, 0, 0, up * side, out], [0, (Math.max(0.05, high) / length) * side, far / length]] as const
      }
      const corners = [at(step, 0), at(step, 1), at(step + 1, 1), at(step + 1, 0)]
      face(side === 1 ? corners : corners.reverse())
    }
  }
  return toGeometry(anchors, offsets, normals, parts, indices)
}

/** The open pages are not over each other any more: the upper ones stand back at the edge that opens. */
export const FAN_MM = 0.4

/** The pages of the open book: they go down into the fold, and the reader sees the leaves at the edge that opens. @param width of the pages, from the fold */
export function createOpenBlock(width: number): BufferGeometry {
  const [anchors, offsets, normals, parts, indices]: [number[], number[], number[], number[], number[]] = [[], [], [], [], []]
  type Corner = readonly [x: number, y: number, z: number, down: number, out: number]
  const face = (normal: readonly [number, number, number], corners: readonly Corner[]) => {
    const start = offsets.length / 3
    for (const [x, y, z, down, out] of corners) {
      anchors.push(x, y, z, 0)
      offsets.push(-down, 0, out)
      normals.push(...normal)
      parts.push(PART.edge, 1, 0)
    }
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
  const top = (share: number, y: number): Corner => [1, y, share, gutterAt(share * width), share * FAN_MM]
  const foot = (share: number, y: number): Corner => [0, y, share, 0, 0]
  for (let step = 0; step + 1 < ACROSS_PAGE.length; step++) {
    const [a, b] = [ACROSS_PAGE[step] ?? 0, ACROSS_PAGE[step + 1] ?? 1]
    face([1, 0, 0], [top(a, 0), top(b, 0), top(b, 1), top(a, 1)])
    face([0, 1, 0], [foot(a, 1), top(a, 1), top(b, 1), foot(b, 1)])
    face([0, -1, 0], [foot(b, 0), top(b, 0), top(a, 0), foot(a, 0)])
  }
  face([0.35, 0, -0.94], [top(1, 0), foot(1, 0), foot(1, 1), top(1, 1)])
  face([-1, 0, 0], [[0, 0, 1, 0, 0], [0, 0, 0, 0, 0], [0, 1, 0, 0, 0], [0, 1, 1, 0, 0]])
  return toGeometry(anchors, offsets, normals, parts, indices)
}

/** A box for a mark on the front of an item. */
export const createPlate = (): BufferGeometry => createBox(PART.mark)

function createBox(part: number): BufferGeometry {
  const anchors: number[] = []
  const offsets: number[] = []
  const normals: number[] = []
  const parts: number[] = []
  const indices: number[] = []
  const face = (normal: readonly [number, number, number], corners: readonly (readonly [number, number, number])[]) => {
    const start = offsets.length / 3
    for (const [x, y, z] of corners) {
      anchors.push(x, y, z, 0)
      offsets.push(0, 0, 0)
      normals.push(...normal)
      parts.push(part, 1, 0)
    }
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
  face([0, 1, 0], [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]])
  face([0, -1, 0], [[0, 0, 1], [1, 0, 1], [1, 0, 0], [0, 0, 0]])
  face([0, 0, -1], [[1, 0, 1], [0, 0, 1], [0, 1, 1], [1, 1, 1]])
  face([1, 0, 0], [[1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0]])
  face([-1, 0, 0], [[0, 0, 1], [0, 0, 0], [0, 1, 0], [0, 1, 1]])
  return toGeometry(anchors, offsets, normals, parts, indices)
}

/** A silk ribbon that hangs over the head of the spine. Its length is the height of the instance. */
export function createRibbon(): BufferGeometry {
  const anchors: number[] = []
  const offsets: number[] = []
  const normals: number[] = []
  const parts: number[] = []
  const indices: number[] = []
  // From the pages, over the head, and down in front of the spine.
  const path = [
    { y: 0, z: -14, offset: -2 },
    { y: 0, z: -4, offset: 0.8 },
    { y: 0, z: 0.3, offset: 0.7 },
    { y: 0, z: 1.6, offset: -1.2 },
    { y: -0.2, z: 1.5, offset: 0 },
    { y: -0.4, z: 1.7, offset: 0 },
    { y: -0.6, z: 1.9, offset: 0 },
    { y: -0.8, z: 1.8, offset: 0 },
    { y: -1, z: 1.6, offset: 0 },
  ]
  path.forEach(({ y, z, offset }, index) => {
    const before = path[Math.max(0, index - 1)] ?? path[0]
    const after = path[Math.min(path.length - 1, index + 1)] ?? path[0]
    const dy = ((after?.y ?? 0) - (before?.y ?? 0)) * 25 + (after?.offset ?? 0) - (before?.offset ?? 0)
    const dz = (after?.z ?? 0) - (before?.z ?? 0)
    const length = Math.hypot(dy, dz) || 1
    for (const x of [0, 1]) {
      anchors.push(x, y, 0, 0)
      // The end has a cut at an angle.
      offsets.push(0, offset - (index === path.length - 1 ? x * 3 : 0), z)
      normals.push(0, dz / length, -dy / length)
      parts.push(PART.edge, 1, 0)
    }
    if (index > 0) {
      const at = index * 2
      indices.push(at - 2, at, at + 1, at - 2, at + 1, at - 1)
    }
  })
  return toGeometry(anchors, offsets, normals, parts, indices)
}

/** The free end of the ribbon in the open book: a flat strip that hangs from the fold. */
export function createTail(): BufferGeometry {
  const anchors: number[] = []
  const offsets: number[] = []
  const normals: number[] = []
  const parts: number[] = []
  const indices: number[] = []
  const steps = 12
  for (let step = 0; step <= steps; step++) {
    for (const x of [0, 1]) {
      anchors.push(x, -step / steps, 0, 0)
      offsets.push(0, step === steps ? -x * 3.5 : 0, 0)
      normals.push(0, 0, 1)
      parts.push(PART.edge, 1, 0)
    }
    if (step === 0) continue
    const at = step * 2
    indices.push(at - 2, at, at + 1, at - 2, at + 1, at - 1)
  }
  return toGeometry(anchors, offsets, normals, parts, indices)
}

/** The forms of the silk ribbon, as the second number of the attribute `part`. The other cloths have 1 there. */
export const SILK = { head: 2, front: 3, open: 4 } as const

interface SilkPoint {
  /** The place across the fold: `up` over the end of the pages, and `out` to the reader. */
  up: number
  out: number
  /** The place on the free part, from 0 at the fold to 1 at the cut end. */
  free: number
}

/** A strip of silk. For `front`, the width goes along the depth of the book, and otherwise along its thickness. */
function createSilk(kind: number, path: readonly SilkPoint[]): BufferGeometry {
  const [anchors, offsets, normals, parts, indices]: [number[], number[], number[], number[], number[]] = [[], [], [], [], []]
  const isFront = kind === SILK.front
  path.forEach(({ up, out, free }, index) => {
    const [before, after] = [path[Math.max(0, index - 1)] ?? path[0], path[Math.min(path.length - 1, index + 1)] ?? path[0]]
    const dUp = (after?.up ?? 0) - (before?.up ?? 0) - 25 * ((after?.free ?? 0) - (before?.free ?? 0))
    const dOut = (after?.out ?? 0) - (before?.out ?? 0)
    const length = Math.hypot(dUp, dOut) || 1
    for (const across of [0, 1]) {
      if (isFront) anchors.push(0, 1 - free, across, 0)
      else anchors.push(across, -free, 0, 0)
      offsets.push(isFront ? out : 0, up, isFront ? 0 : out)
      normals.push(isFront ? -dUp / length : 0, dOut / length, isFront ? 0 : -dUp / length)
      parts.push(PART.edge, kind, free)
    }
    if (index === 0) return
    const at = index * 2
    // Across a front, the numbers go to the spine, and across an edge they go to the right. So one order is right for both.
    indices.push(at - 2, at, at + 1, at - 2, at + 1, at - 1)
  })
  return toGeometry(anchors, offsets, normals, parts, indices)
}

const freeSteps = (steps: number, at: (free: number) => { up: number; out: number }) =>
  Array.from({ length: steps }, (_, index) => ({ free: (index + 1) / steps, ...at((index + 1) / steps) }))

/** The ribbon of a closed book: out of the pages at the head, over the headband and the end of the spine, and down. The shader bends the free part to the floor. */
export const createHeadRibbon = (): BufferGeometry => createSilk(SILK.head, [
  { up: -4.5, out: -10, free: 0 },
  { up: -0.6, out: -6, free: 0 },
  { up: 0.75, out: -2.2, free: 0 },
  { up: 0.85, out: 0.1, free: 0 },
  { up: 0.35, out: 1.1, free: 0 },
  { up: -0.6, out: 1.5, free: 0 },
  ...freeSteps(8, () => ({ up: -0.6, out: 1.5 })),
])

/** The ribbon of a book that shows its front: over the upper edge of the board, and down on the cover. It ends at the foot of its box. */
export const createFrontRibbon = (): BufferGeometry => createSilk(SILK.front, [
  { up: -5.6, out: -4, free: 0 },
  { up: -1.4, out: -3.2, free: 0 },
  { up: -0.05, out: -2, free: 0 },
  { up: 0.1, out: -0.6, free: 0 },
  { up: -0.3, out: 0.35, free: 0 },
  { up: -1.3, out: 0.75, free: 0 },
  ...freeSteps(6, (free) => ({ up: -1.3 * (1 - free), out: 0.7 - 0.35 * Math.sin(free * Math.PI) })),
])

/** The ribbon in the open book: from the head along the fold, over the lower edge of the pages, and down. `bookSize.z` is the part of it that lies on the page. */
export const createOpenRibbon = (): BufferGeometry => createSilk(SILK.open, [{ up: 0, out: 0, free: 0 }, ...freeSteps(32, () => ({ up: 0, out: 0 }))])
