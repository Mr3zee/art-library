import { BufferAttribute, BufferGeometry } from 'three'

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
/** The width of the hinge between the spine and the cover. */
export const HINGE_MM: Record<Binding, number> = { CLOTH: 9, LEATHER: 8, PAPER: 4 }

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
      x: [0.5 + sin * radius, 0],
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
  const hinge = HINGE_MM[binding]
  const board = BOARD_MM[binding]
  const depth = binding === 'PAPER' ? 0.12 : 1
  const point = (offset: number, z: number, normal: readonly [number, number], part: number = PART.front): OutlinePoint => ({
    x: [1, offset],
    z: [0, curve, z],
    normal,
    part,
    arc: 0,
  })
  const edge = (offset: number, z: number, normal: readonly [number, number]): OutlinePoint => ({
    x: [1, offset],
    z: [1, 0, z],
    normal,
    part: PART.edge,
    arc: 0,
  })
  const tilt = binding === 'PAPER' ? 0.15 : 0.6
  const flat = Math.sqrt(1 - tilt * tilt)
  return [
    ...(isLoose ? [point(-board, -hinge * 0.2, [0, 1], PART.edge)] : []),
    point(0, -0.6, [0.95, 0.3]),
    point(0, -hinge * 0.3, [flat, -tilt]),
    point(-depth, -hinge * 0.6, [1, 0]),
    point(0, -hinge * 0.95, [flat, tilt]),
    point(0, -hinge * 1.15, [1, 0]),
    { ...edge(0, 0.6, [1, 0]), part: PART.front },
    edge(-0.5, 0, [0.7, -0.7]),
    edge(-board, 0, [0, -1]),
    ...(isLoose
      ? [
          edge(-board, 0.05, [-1, 0]),
          { ...point(-board, -hinge * 0.2, [-1, 0]), part: PART.edge },
        ]
      : []),
  ]
}

function createRings(binding: Binding): Ring[] {
  const board = BOARD_MM[binding]
  const round = Math.min(0.7, board * 0.4)
  const rings: Ring[] = [
    { y: [0, OVERHANG_MM[binding] + 1], inset: board, up: 0, band: 0, isInside: true },
    { y: [0, 0], inset: board, up: -1, band: 0 },
    { y: [0, 0], inset: round, up: -1, band: 0 },
    { y: [0, round], inset: 0, up: -0.25, band: 0 },
    { y: [0, round + 1.5], inset: 0, up: 0, band: 0 },
  ]
  if (binding === 'LEATHER') {
    for (const band of BANDS) {
      rings.push(
        { y: [band, -3.4], inset: 0, up: 0, band: 0 },
        { y: [band, -2], inset: 0, up: -0.75, band: 0.7 },
        { y: [band, -0.6], inset: 0, up: -0.2, band: 1.7 },
        { y: [band, 0.6], inset: 0, up: 0.2, band: 1.7 },
        { y: [band, 2], inset: 0, up: 0.75, band: 0.7 },
        { y: [band, 3.4], inset: 0, up: 0, band: 0 },
      )
    }
  }
  rings.push(
    { y: [1, -round - 1.5], inset: 0, up: 0, band: 0 },
    { y: [1, -round], inset: 0, up: 0.25, band: 0 },
    { y: [1, 0], inset: round, up: 1, band: 0 },
    { y: [1, 0], inset: board, up: 1, band: 0 },
    { y: [1, -OVERHANG_MM[binding] - 1], inset: board, up: 0, band: 0, isInside: true },
  )
  return rings
}

class CaseBuilder {
  private readonly anchors: number[] = []
  private readonly offsets: number[] = []
  private readonly normals: number[] = []
  private readonly parts: number[] = []
  private readonly indices: number[] = []

  sweep(outline: OutlinePoint[], rings: Ring[]) {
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
        this.anchors.push(point.x[0], ring.y[0], point.z[0], point.z[1])
        this.offsets.push(point.x[1] + nx * out, ring.y[1], point.z[2] + nz * (out + band))
        this.normals.push(nx * side, up, nz * side)
        this.parts.push(point.part, 1, point.arc)
      }
    }
    // On a shelf, the spine covers the rest of the book. With the spine first, the graphics card computes no light for the hidden parts.
    const isSpine = (index: number) => outline[index]?.part === PART.spine && outline[index + 1]?.part === PART.spine
    for (const isFirst of [true, false]) {
      for (let ring = 0; ring + 1 < rings.length; ring++) {
        for (let index = 0; index + 1 < outline.length; index++) {
          if (isSpine(index) !== isFirst) continue
          const a = start + ring * outline.length + index
          const c = a + outline.length
          this.indices.push(a, a + 1, c + 1, a, c + 1, c)
        }
      }
    }
  }

  build(): BufferGeometry {
    return toGeometry(this.anchors, this.offsets, this.normals, this.parts, this.indices)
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
