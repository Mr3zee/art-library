import { smooth } from '../books/pose.ts'
import { CARD, type CanPlan } from './canPlan.ts'

/** The parts of the opening, each from 0 to 1. The can closes on the same way back. */
export interface OpenCanPose {
  /** The lid goes up from the can, over to its left side, and down beside it. */
  lift: number
  aside: number
  down: number
  /** The card comes up from the reel, and goes to the right while it becomes as large as a card in a hand. */
  rise: number
  across: number
  /** The free end of the leader goes down from the reel and to the left. */
  leader: number
}

/** At its end, a little too much film comes off the reel, and the reel takes it back. In parts of the length of the leader. */
const settle = (share: number) => (share > 0 && share < 1 ? 0.014 * Math.sin(share * Math.PI) ** 2 : 0)

/** @param value the way from the closed can (0) to the open one (1) */
export function openCanPose(value: number): OpenCanPose {
  return {
    lift: smooth(0, 0.2, value),
    aside: smooth(0.14, 0.54, value),
    // The two rims are apart only at the end of the way to the side.
    down: smooth(0.54, 0.7, value),
    // The card stays below the edge of the can until the lid is away.
    rise: smooth(0.4, 0.58, value),
    across: smooth(0.52, 0.86, value),
    leader: smooth(0.58, 0.97, value) + settle((value - 0.88) / 0.12),
  }
}

/** The part of the radius of the can that the card on the reel may use. */
const ON_REEL = 0.8

/** The size of the card on the reel in parts of its size in front of the reader. Its corners stay inside of the can. */
export function cardOnReel({ can, unit }: CanPlan): number {
  return Math.min(1, (can.radius * ON_REEL) / (Math.hypot(CARD.width, CARD.height) / 2) / unit)
}
