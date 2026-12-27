import type { BufferGeometry } from 'three'
import { turned } from '../../objects/turned.ts'

/** The profile of a cup at an end of a post, open to the boards: the radius, and the way to the boards. */
const FORM = [[0, -4], [6.8, -4], [7.7, -3.4], [8, -2.4], [8, 2.6], [7.6, 3], [6.9, 2.8], [6.8, 0]] as const
/** The flat of a cup, from the middle of the post. The things on the boards go past it, and a sleeve still goes into the cup. */
export const CUP_FLAT = 6.9

/**
 * The end of the band goes into this cup. Its side to the things is flat, because the boards carry them past it.
 *
 * @param up `1` for the cup at the lower end of a post, and `-1` for the one at the upper end
 * @param inward the direction of the things along X
 */
export function trolleyCup(up: 1 | -1, inward: 1 | -1): BufferGeometry {
  const form = FORM.map(([r, y]) => [r, y * up] as const)
  const cup = turned(up === 1 ? form : form.toReversed(), 28, 1)
  const position = cup.getAttribute('position')
  for (let index = 0; index < position.count; index++) position.setX(index, inward * Math.min(CUP_FLAT, position.getX(index) * inward))
  return cup
}
