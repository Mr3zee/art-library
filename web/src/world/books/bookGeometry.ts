import type { BufferGeometry } from 'three'
import { ACROSS_PAGE, FOOT_EXIT, gutterAt } from './bookForm.ts'
import { BANDS, BOARD_MM, CASE, CORNER_MM, createBox, CURVE, FAN_MM, OVERHANG_MM, PART, SHOULDER_MM, SILK, toGeometry, type Binding } from './caseGeometry.ts'

/** The triangles of one book, for the budget of its room. */
export const TRIANGLES = { CLOTH: 612, PAPER: 360, LEATHER: 1284, block: 44, footRibbon: 46 }

interface OutlinePoint {
  /** x = share * thickness + offset */
  x: readonly [share: number, offset: number]
  /** z = -(share of the width) - (share of the thickness) + offset */
  z: readonly [width: number, thickness: number, offset: number]
  normal: readonly [x: number, z: number]
  part: number
  /** The length of the curve of the spine from its middle, in parts of the thickness. On a side, the length to the end of the spine, so its grain goes on there. */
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
    arc: -point.arc,
  }
}

/** The places of the points on the spine of a paperback, in parts of its half. */
const FOLDS = [-1, -0.92, 0, 0.92, 1]

/** The circle of the spine, in parts of the thickness, and half of its angle. */
function arcOf(binding: Binding) {
  const [curve, half] = [CURVE[binding], 0.5]
  const radius = (half * half + curve * curve) / (2 * curve)
  return { radius, reach: Math.asin(half / radius) }
}

function outlineOfSpine(binding: Binding): OutlinePoint[] {
  const shoulder = SHOULDER_MM[binding]
  const { radius, reach } = arcOf(binding)
  const steps = binding === 'PAPER' ? 4 : 12
  return Array.from({ length: steps + 1 }, (_, index) => {
    // Only the small fold at the corner of a paperback turns to the side, so its gloss is a thin line.
    const angle = (binding === 'PAPER' ? (FOLDS[index] ?? 0) : (index / steps) * 2 - 1) * reach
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
  const { radius, reach } = arcOf(binding)
  const arc = radius * reach
  const point = (offset: number, z: number, normal: readonly [number, number], part: number = PART.front): OutlinePoint => ({
    x: [1, offset],
    z: [0, curve, z],
    normal,
    part,
    arc,
  })
  const edge = (offset: number, z: number, normal: readonly [number, number], part: number = PART.edge): OutlinePoint => ({
    x: [1, offset],
    z: [1, 0, z],
    normal,
    part,
    arc,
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
        this.parts.push(point.part, CASE, point.arc)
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

interface SilkPoint {
  /** The middle of the strip: `aside` along the width of the free part, `up` over the edge of the pages, and `out` to the reader. */
  aside?: number
  up: number
  out: number
  /** The angle of the width on the edge of the pages, from the width of the free part to the depth of the book. */
  turned?: number
  /** The width where the strip is turned, in parts of its usual one. */
  wide?: number
  /** The place on the free part, from 0 at the edge to 1 at the cut end. */
  free: number
}

/**
 * A strip of silk that begins at `path`. The shader forms its free part.
 *
 * @param steps the parts of the free part
 * @param goes the way of the free part at its start: down in front of the pages, or out below the foot
 * @param wide the width of the strip in millimeters, where it is turned
 */
function createSilk(kind: number, steps: number, goes: 'down' | 'out', path: readonly SilkPoint[] = [{ up: 0, out: 0, free: 0 }], wide = 0): BufferGeometry {
  const [anchors, offsets, normals, parts, indices]: [number[], number[], number[], number[], number[]] = [[], [], [], [], []]
  const { up, out } = path.at(-1) ?? { up: 0, out: 0 }
  const points: SilkPoint[] = [...path, ...Array.from({ length: steps }, (_, index) => ({ up, out, free: (index + 1) / steps }))]
  points.forEach(({ aside = 0, up, out, turned = 0, wide: share = 1, free }, index) => {
    const [before, after] = [points[Math.max(0, index - 1)] ?? points[0], points[Math.min(points.length - 1, index + 1)] ?? points[0]]
    const further = 25 * ((after?.free ?? 0) - (before?.free ?? 0))
    const dUp = (after?.up ?? 0) - (before?.up ?? 0) - (goes === 'down' ? further : 0)
    const [dAside, dOut] = [(after?.aside ?? 0) - (before?.aside ?? 0), (after?.out ?? 0) - (before?.out ?? 0) + (goes === 'out' ? further : 0)]
    const [cos, sin] = [Math.cos(turned), Math.sin(turned)]
    // The way of the strip on the edge, square to its width.
    const along = cos * dOut - sin * dAside
    const length = Math.hypot(dUp, along) || 1
    for (const across of [0, 1]) {
      const half = turned === 0 ? 0 : (across - 0.5) * wide * share
      anchors.push(turned === 0 ? across : 0.5, 0, 0, 0)
      offsets.push(aside + half * cos, up, out + half * sin)
      normals.push((sin * dUp) / length, along / length, (-cos * dUp) / length)
      parts.push(PART.edge, kind, free)
    }
    if (index === 0) return
    const at = index * 2
    indices.push(at - 2, at, at + 1, at - 2, at + 1, at - 1)
  })
  return toGeometry(anchors, offsets, normals, parts, indices)
}

/**
 * The ribbon of a shut book: down between the pages, out below them, and under the end of the spine. The shader lays the free part on the board and over its
 * edge, see `hangSilk`. On a book that shows its front, it comes out below the front, see `aroundFoot`.
 */
export function createFootRibbon(): BufferGeometry {
  const { up, out } = FOOT_EXIT
  return createSilk(SILK.foot, 20, 'out', [
    { up: up + 5, out: -10, free: 0 },
    { up: up + 1.6, out: -9, free: 0 },
    { up, out: -6.5, free: 0 },
    { up, out, free: 0 },
  ])
}

/** The bend of the ribbon on the head of the pages, in millimeters. */
const HEAD_BEND_MM = 3

/**
 * The ribbon in the open book. It is fixed at the head: its end is glued to the inner side of the spine, and it comes up between the spine and the pages.
 * It lies flat in a bend on the head of the pages, goes down along the fold, and hangs over their lower edge. `bookSize.z` is the part of it that lies on
 * the page.
 *
 * @param toSpine the way from the middle of the ribbon in the fold to its glued end
 * @param depth the thickness of the pages
 */
export function createOpenRibbon(wide: number, toSpine: number, depth: number): BufferGeometry {
  // A thin book has less space behind the open page, so the silk is folded to a narrow strip there.
  const bend = Math.min(HEAD_BEND_MM, toSpine, (depth - 0.5) / 1.95)
  const folded = Math.min(1, (1.9 * bend) / wide)
  const steps = 6
  const glued = { aside: -toSpine, out: -bend, turned: -Math.PI / 2, wide: folded, free: 0 }
  return createSilk(SILK.open, 32, 'down', [
    { ...glued, up: -8 },
    { ...glued, up: -0.3 },
    { ...glued, aside: 0.4 - toSpine, up: 0.5 },
    ...Array.from({ length: steps }, (_, index) => {
      const angle = ((index / steps) * Math.PI) / 2
      return { aside: bend * (Math.sin(angle) - 1), out: -bend * Math.cos(angle), up: 0.6, turned: angle - Math.PI / 2, wide: folded, free: 0 }
    }),
    { up: 0.5, out: 0, free: 0 },
    { up: 0, out: 0.2, free: 0 },
  ], wide)
}

/** A ribbon on the ribbon card. The shader folds its glued end, and it bends the rest. */
export const createCardRibbon = (): BufferGeometry => createSilk(SILK.card, 24, 'down')
