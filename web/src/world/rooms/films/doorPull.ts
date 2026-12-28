import { at, facing } from '../../objects/parts.ts'
import type { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { turned } from '../../objects/turned.ts'
import { softPlate } from './forms.ts'

/**
 * The flat pull of a door, as on a walnut sideboard: a flat brass bar on two posts. It stands in the hollow between the molding and the raised field, so
 * the fingers go behind it there, and it is almost level with the frame. All sizes are from the middle of the upright of the frame and from its front.
 */
const PULL = {
  /** The middle of the hollow. */
  x: -27.5,
  bar: { width: 7, height: 66, thick: 2.4 },
  /** So far is the bar in front of the frame. The flaps of the lift open right in front of it. */
  proud: 0.2,
  /** The floor of the hollow is so far behind the frame. */
  hollow: 10,
  posts: { y: 24, radius: 2, foot: 3.5 },
  /** The ends of the posts in the bar. */
  rivet: { radius: 1.7, high: 0.35 },
} as const

export function addDoorPull(brass: SolidBuilder, x: number, y: number, z: number) {
  const { bar, proud, hollow, posts, rivet } = PULL
  const middle = x + PULL.x
  const back = z + proud - bar.thick
  brass.add(softPlate({ width: bar.width, height: bar.height, depth: bar.thick, round: bar.width / 2 - 0.2, bevel: 0.9, corners: 8, steps: 3, crown: 0.3 }), at(middle - bar.width / 2, y - bar.height / 2, back))
  const long = back - (z - hollow)
  for (const side of [-1, 1]) {
    const high = y + side * posts.y
    // A foot on the wood, a waist, and a shoulder below the bar.
    brass.add(turned([[posts.foot, 0], [posts.foot, 0.7], [posts.foot - 0.5, 1.2], [posts.radius, 2], [posts.radius, long - 1.2], [posts.radius + 0.7, long - 0.5], [posts.radius + 0.7, long + 0.2]], 24, 2), facing(middle, high, z - hollow))
    brass.add(turned([[rivet.radius, 0], [rivet.radius - 0.3, 0.2], [0, rivet.high]], 24, 2), facing(middle, high, z + proud - 0.02))
  }
}
