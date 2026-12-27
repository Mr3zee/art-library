import { BufferAttribute, BufferGeometry } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { SolidPart } from './SolidBuilder.ts'

/** For each attribute that a builder adds, the value that changes nothing in the picture. */
const NEUTRAL: Readonly<Record<string, readonly number[]>> = {
  uv: [0, 0],
  /** The brightness of a piece, see `SolidBuilder`. */
  tint: [1],
  /** The dirt in the hollows of a turned piece, see `turned`. */
  shade: [1],
  color: [1, 1, 1],
  /** How far the air moves a point of a feather. */
  soft: [0],
  /** A place without a picture. */
  pictureRect: [0, 0, 0, 0],
  /** A place without ink, and with the grain of `uv`, see `solidMaterial.ts`. */
  spread: [0, -1000],
}

/**
 * Makes one geometry from several ones. They can come from different builders: a part without an attribute of another part gets its neutral value.
 * The parts stay as they are. The collision check still finds each piece of them, see `SolidPart`.
 *
 * @throws Error if a part doesn't have an attribute that has no neutral value
 */
export function joinGeometries(parts: readonly BufferGeometry[]): BufferGeometry {
  const sizes = new Map(parts.flatMap((part) => Object.entries(part.attributes).map(([name, { itemSize }]) => [name, itemSize] as const)))
  const hasIndex = parts.some((part) => part.index)
  const whole = mergeGeometries(parts.map((part) => completed(part, sizes, hasIndex)))
  whole.userData['parts'] = listPieces(parts)
  return whole
}

function listPieces(parts: readonly BufferGeometry[]): SolidPart[] {
  let first = 0
  return parts.flatMap((part) => {
    const from = first
    const { count } = part.getAttribute('position')
    first += count
    const pieces = (part.userData['parts'] as SolidPart[] | undefined) ?? [{ start: 0, end: count }]
    return pieces.map((piece) => ({ ...piece, start: piece.start + from, end: piece.end + from }))
  })
}

/** A copy that shares the arrays of the part, and has all attributes. */
function completed(part: BufferGeometry, sizes: ReadonlyMap<string, number>, hasIndex: boolean): BufferGeometry {
  const { count } = part.getAttribute('position')
  const whole = new BufferGeometry()
  for (const [name, size] of sizes) whole.setAttribute(name, part.hasAttribute(name) ? part.getAttribute(name) : neutral(name, size, count))
  if (hasIndex) whole.setIndex(part.index ?? Array.from({ length: count }, (_, index) => index))
  return whole
}

function neutral(name: string, size: number, count: number): BufferAttribute {
  const value = NEUTRAL[name]
  if (value?.length !== size) throw new Error(`A part has no attribute "${name}", and there is no neutral value of ${String(size)} numbers for it.`)
  return new BufferAttribute(new Float32Array(Array.from({ length: count }, () => value).flat()), size)
}
