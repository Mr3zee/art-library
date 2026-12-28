import { LAMP, LENS, type Room } from '../room.ts'
import type { Side } from '../ways.ts'

/** The free space between the turned sign and the shade of the lamp. */
const GAP_MM = 10
/** Without a lamp in front of it, the sign only leaves the edge of the view. The right one hangs nearer to its edge, and goes until all of it is in the room. */
const FROM_EDGE_MM = 34
/** The free space between the turned sign and a thing that stands beside it. A narrow window has not much more. */
const BESIDE_MM = 1

/** The place of the reader's eye. */
export interface Eye { x: number; z: number }

/**
 * The middle of a sign that came off the wall and shows its back. The lamp hangs nearer to the reader and would hide the words, so the sign goes past
 * it to the middle of the room. The reader stands anywhere between the middle of the room and the place in front of the lamp, and sees the shade at
 * another place of the wall from each of them.
 *
 * A thing that stands beside the left sign is nearer to the reader too, and it hides more of the wall in a wide window than in a narrow one. No place is
 * free of it in each window, so this part of the place depends on the eye.
 *
 * @param rest the middle of the sign on its wires
 * @param half a half of the width of the sign at its place near the reader
 * @param z the depth of that place
 * @param eye the place of the reader when the sign leaves the wall
 */
export function turnedPlace(room: Pick<Room, 'width' | 'height' | 'lamp' | 'besideSign'>, side: Side, rest: number, half: number, z: number, eye: Eye): number {
  const [middle, distance] = [room.width / 2, room.height / 2 / LENS]
  const seen = (x: number) => middle + ((x - middle) * (distance - z)) / (distance - LAMP.z)
  const [left, right] = [room.lamp.x - LAMP.radius, room.lamp.x + LAMP.radius]
  const from = Math.min(left, seen(left)) - GAP_MM - half
  const to = Math.max(right, seen(right)) + GAP_MM + half
  const x = side === 'left' ? rest + FROM_EDGE_MM : Math.min(rest - FROM_EDGE_MM, room.width - half)
  const place = x <= from || x >= to ? x : side === 'left' ? to : from
  const { besideSign } = room
  if (!besideSign || side === 'right') return place
  const edge = eye.x + ((besideSign.x - eye.x) * (eye.z - z)) / (eye.z - besideSign.z)
  return Math.min(place, edge - BESIDE_MM - half)
}
