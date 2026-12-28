import { LAMP, LENS, type Room } from '../room.ts'
import type { Side } from '../ways.ts'

/** The free space between the turned sign and the shade of the lamp. */
const GAP_MM = 10
/** Without a lamp in front of it, the sign only leaves the edge of the view. */
const FROM_EDGE_MM = 34

/**
 * The middle of a sign that came off the wall and shows its back. The lamp hangs nearer to the reader and would hide the words, so the sign goes past
 * it to the middle of the room. The reader stands anywhere between the middle of the room and the place in front of the lamp, and sees the shade at
 * another place of the wall from each of them.
 *
 * @param rest the middle of the sign on its wires
 * @param half a half of the width of the sign at its place near the reader
 * @param z the depth of that place
 */
export function turnedPlace(room: Pick<Room, 'width' | 'height' | 'lamp'>, side: Side, rest: number, half: number, z: number): number {
  const inward = side === 'left' ? 1 : -1
  const [middle, distance] = [room.width / 2, room.height / 2 / LENS]
  const seen = (x: number) => middle + ((x - middle) * (distance - z)) / (distance - LAMP.z)
  const [left, right] = [room.lamp.x - LAMP.radius, room.lamp.x + LAMP.radius]
  const from = Math.min(left, seen(left)) - GAP_MM - half
  const to = Math.max(right, seen(right)) + GAP_MM + half
  const x = rest + inward * FROM_EDGE_MM
  if (x <= from || x >= to) return x
  return side === 'left' ? to : from
}
