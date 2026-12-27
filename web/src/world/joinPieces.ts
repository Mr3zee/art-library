import type { BufferGeometry } from 'three'
import { joinGeometries } from './objects/joinGeometries.ts'
import type { Piece } from './rooms/RoomDescription.ts'

/** The points of one piece in the order in which the graphics card draws them, as in `drawRange`. */
interface PieceRange {
  name: string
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
 * first one. Use it only for pieces that are always there together.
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
  if (!first || others.length === 0) return first ? [first] : []
  const geometry = joinGeometries(pieces.map((piece) => piece.geometry))
  let start = 0
  geometry.userData['pieces'] = pieces.map(({ name = '', geometry: { index, attributes } }): PieceRange => {
    const { count } = index ?? attributes['position'] ?? { count: 0 }
    start += count
    return { name, start: start - count, count }
  })
  return [{ ...first, geometry }]
}

/** The parts of a joined geometry that come from the pieces with this name. It is empty for a geometry of only one piece. */
export const rangesOf = ({ userData }: BufferGeometry, name: string): readonly PieceRange[] =>
  ((userData['pieces'] ?? []) as PieceRange[]).filter((piece) => piece.name === name)
