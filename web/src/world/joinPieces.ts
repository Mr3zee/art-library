import { BufferAttribute, type BufferGeometry, type Mesh } from 'three'
import { joinGeometries } from './objects/joinGeometries.ts'
import type { Piece, ShadedThing } from './rooms/RoomDescription.ts'

/** The points of one piece in the order in which the graphics card draws them, as in `drawRange`. */
interface PieceRange {
  name: string
  of: ShadedThing | undefined
  start: number
  count: number
}

const isLike = (one: Piece, other: Piece) =>
  one.material === other.material &&
  one.order === other.order &&
  (one.castsShadow ?? true) === (other.castsShadow ?? true) &&
  one.shadowCell === other.shadowCell &&
  (one.receivesShadow ?? true) === (other.receivesShadow ?? true)

/**
 * Makes one piece from all pieces that differ only in their geometry, so the graphics card draws them in one call. The new piece has the name of the
 * first one. Use it only for pieces that are always there together, or for shades: `drawShades` leaves out the ones without their thing.
 *
 * The reader and a guest never see the room at the same time. So a piece for both goes into the one of the reader and into the one of the guest.
 */
export function joinPieces(pieces: readonly Piece[]): Piece[] {
  const kinds: Piece[][] = []
  for (const piece of pieces) {
    const kind = kinds.find(([first]) => first && isLike(first, piece))
    if (kind) kind.push(piece)
    else kinds.push([piece])
  }
  return kinds.flatMap((kind) => {
    const [ofBoth, ofReader, ofGuest] = [undefined, 'reader', 'guest'].map((who) => kind.filter(({ onlyFor }) => onlyFor === who)) as [Piece[], Piece[], Piece[]]
    const groups = ofReader.length > 0 && ofGuest.length > 0 ? [[...ofReader, ...ofBoth], [...ofGuest, ...ofBoth]] : [ofBoth, ofReader, ofGuest]
    return groups.flatMap(join)
  })
}

function join(pieces: readonly Piece[]): Piece[] {
  const [first, ...others] = pieces
  if (!first) return []
  if (others.length === 0 && !first.of) return [first]
  return [{ ...first, geometry: joinNamed(pieces) }]
}

/** Makes one geometry from several ones. The catalog of the elements still finds each one by its name, see `rangesOf`. */
export function joinNamed(pieces: readonly Pick<Piece, 'name' | 'of' | 'geometry'>[]): BufferGeometry {
  const geometry = joinGeometries(pieces.map((piece) => piece.geometry))
  let start = 0
  geometry.userData['pieces'] = pieces.map(({ name = '', of, geometry: { index, attributes } }): PieceRange => {
    const { count } = index ?? attributes['position'] ?? { count: 0 }
    start += count
    return { name, of, start: start - count, count }
  })
  return geometry
}

/** The parts of a joined geometry that come from the pieces with this name. It is empty for a geometry of only one piece. */
export const rangesOf = ({ userData }: BufferGeometry, name: string): readonly PieceRange[] =>
  ((userData['pieces'] ?? []) as PieceRange[]).filter((piece) => piece.name === name)

/** The painted shades of a thing in a joined geometry, each one as its own geometry, also while `drawShades` leaves them out. The catalog of the elements shows them. */
export function shadesOf(geometry: BufferGeometry, thing: string): BufferGeometry[] {
  const { index, userData } = geometry
  if (!index) return []
  const whole = (userData['wholeIndex'] ?? index.array) as typeof index.array
  return ((userData['pieces'] ?? []) as PieceRange[]).filter(({ of }) => of === thing).map(({ start, count }) => {
    const shade = geometry.clone().setIndex(new BufferAttribute(whole.slice(start, start + count), 1))
    shade.setDrawRange(0, Infinity)
    return shade
  })
}

/**
 * Draws only the shades whose thing is there, still in one call. A piece without a thing of its own is always there. It changes nothing in a
 * geometry without shades.
 */
export function drawShades({ geometry }: Mesh, isThere: (thing: ShadedThing) => boolean) {
  const { index, userData } = geometry
  const pieces = (userData['pieces'] ?? []) as PieceRange[]
  if (!index || !pieces.some(({ of }) => of)) return
  const whole = (userData['wholeIndex'] ??= index.array.slice()) as typeof index.array
  let end = 0
  for (const { of, start, count } of pieces) {
    if (of && !isThere(of)) continue
    index.array.set(whole.subarray(start, start + count), end)
    end += count
  }
  index.needsUpdate = true
  geometry.setDrawRange(0, end)
}
