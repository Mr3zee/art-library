import { tokens } from '../../design/design.ts'
import type { Actor } from './Actor.ts'
import { smooth } from './pose.ts'

const RADIANS = Math.PI / 180
/** The start speed of a swing that goes about one degree far. */
const PUSH_SPEED = 18

/** The actor of the book that is this number of steps to the right, or to the left with a negative number. */
export type NeighborOf = (actor: Actor, step: number) => Actor | undefined

/** Only an item that stands on its board leans and swings. */
const canSwing = ({ mode, kind, position }: Actor) => mode === 'shelf' && kind.canLean && position === 'standing'

/**
 * The lean of the books beside a pulled book. They lean into the free space, and before the book comes back, they stand
 * up and give way.
 *
 * @param openness how far the book is out of its gap, from 0 to 1
 * @returns the angle that comes on top of the own lean of a book
 */
export function leansBeside(away: Actor, openness: number, neighborOf: NeighborOf): Map<Actor, number> {
  const leans = new Map<Actor, number>()
  if (openness <= 0 || !canSwing(away)) return leans
  const into = smooth(0.3, 0.85, openness)
  // The hinges of the book push the neighbors apart while it is in the gap.
  const apart = smooth(0.02, 0.16, openness) * (1 - smooth(0.2, 0.42, openness))
  const push = tokens['motion.push'] * RADIANS * apart
  for (const [step, share, room] of [[1, 1, 0.7], [-1, 0.4, 0.3]] as const) {
    const other = neighborOf(away, step)
    if (!other || !canSwing(other) || other.place.placed.leanDegrees > 0) continue
    const widest = Math.asin(Math.min(1, away.size.thickness / other.size.height))
    const most = Math.min(tokens['motion.relax'] * RADIANS * share, widest * room)
    leans.set(other, step * (most * into - push * 0.8))
  }
  for (const step of [2, -2]) {
    const other = neighborOf(away, step)
    if (other && canSwing(other) && other.place.placed.leanDegrees === 0) leans.set(other, Math.sign(step) * -push * 0.35)
  }
  return leans
}

/** A heavy book that comes to its board pushes its neighbors more. Returns the books that move. */
export function pushNeighbors(landed: Actor, neighborOf: NeighborOf): Actor[] {
  const strength = tokens['motion.push'] * RADIANS * (0.5 + 1.4 * landed.weight) * PUSH_SPEED
  return [-3, -2, -1, 1, 2, 3].flatMap((step) => {
    const other = neighborOf(landed, step)
    // The reader has the book in the hand, so nothing pushes it.
    if (!other || !canSwing(other) || other.isAway) return []
    other.lean.push((-Math.sign(step) * strength) / Math.abs(step))
    return [other]
  })
}
