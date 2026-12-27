import { BufferAttribute, BufferGeometry } from 'three'

/**
 * The numbers of the form of a book, and the parts that other things have too. `bookGeometry.ts` has the book itself.
 *
 * Each part is a geometry that fits each size. A point has a share of the size of the book (`anchor`) and
 * a fixed distance in millimeters (`position`), so the thickness of the boards and the width of the hinge are the
 * same for a thin and for a thick book, and all books of one binding are one draw call.
 *
 * In a book, X goes from the back cover to the front cover, Y goes up, and the spine is at Z = 0. The pages are
 * behind it.
 */
export type Binding = 'CLOTH' | 'PAPER' | 'LEATHER'

/** The thickness of the cover, and how far it stands out over the pages. */
export const BOARD_MM: Record<Binding, number> = { CLOTH: 2.4, LEATHER: 2.4, PAPER: 0.7 }
/** A thinner book has thinner boards. Otherwise its two boards are thicker than its pages, and they look like blocks with a slit between them. */
export const THIN_BOOK_MM = 16
/** The thickness of one board of a book. The shader makes the same from the size of the book, see `bookPoint`. */
export const boardOf = (binding: Binding, thickness: number): number => BOARD_MM[binding] * Math.min(1, thickness / THIN_BOOK_MM)
export const OVERHANG_MM: Record<Binding, number> = { CLOTH: 3, LEATHER: 3, PAPER: 0.15 }
/** The depth of the curve of the spine, in parts of the thickness. */
export const CURVE: Record<Binding, number> = { CLOTH: 0.15, LEATHER: 0.19, PAPER: 0.025 }
/** The spine of a bound book is narrower than its boards on each side, so the reader sees the joint and the shoulder of the board beside it. */
export const SHOULDER_MM: Record<Binding, number> = { CLOTH: 1.1, LEATHER: 1.1, PAPER: 0 }
/** The radius of the corners of the boards. */
export const CORNER_MM: Record<Binding, number> = { CLOTH: 1.8, LEATHER: 2.2, PAPER: 0.5 }
/** The deepest line of the joint, from the end of the spine. The shader has a shadow there. */
export const JOINT_MM: Record<Binding, number> = { CLOTH: 3.8, LEATHER: 3.8, PAPER: 6 }

/** The places of the raised bands of a leather spine, in parts of the height. */
export const BANDS = [0.1, 0.2, 0.8, 0.9] as const

/** The open pages are not over each other any more: the upper ones stand back at the edge that opens. */
export const FAN_MM = 0.4

/** The forms of the silk ribbon, as the second number of the attribute `part`. The other cloths have 1 there. */
export const SILK = { head: 2, front: 3, open: 4 } as const

/** The second number of the attribute `part` for the case of a book: its distances through the thickness get smaller for a thin book. */
export const CASE = -1

/**
 * A `mark` is a thin thing on the front of an item. Its number is far from the other ones: at the outline of a narrow triangle between two parts, the
 * graphics card extends their numbers past the larger one.
 */
export const PART = { spine: 0, front: 1, back: 2, edge: 3, mark: 1000 } as const

/** A geometry from its points. */
export function toGeometry(anchors: number[], offsets: number[], normals: number[], parts: number[], indices: number[]) {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(offsets), 3))
  geometry.setAttribute('anchor', new BufferAttribute(new Float32Array(anchors), 4))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('part', new BufferAttribute(new Float32Array(parts), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array((offsets.length / 3) * 2), 2))
  geometry.setIndex(indices)
  return geometry
}

/** A box for a mark on the front of an item. */
export const createPlate = (): BufferGeometry => createBox(PART.mark)

export function createBox(part: number): BufferGeometry {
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
