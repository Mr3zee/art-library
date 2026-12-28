import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { FIGURE_PLACE } from './figurePlan.ts'

/** The same limit as for a spring: after a slow frame, the figures show a slower way and no jump. */
export const LONGEST_STEP = 1 / 24

type TimeToken = 'motion.figures' | 'motion.shutter' | 'motion.shutter-fast'

/**
 * A way of the figures on the desk. Usually it is the way along the desk for the first choice (P-277): from outside of the view to the middle, and back to their place at
 * the right. They are heavy, so they start and stop slowly.
 *
 * With the calm setting, the way is the same and faster, because a motion of the room is always complete.
 */
export class FiguresWay {
  private from: number
  private to: number
  private readonly usual: TimeToken
  private readonly calm: TimeToken
  /** The part of the time that is over, from 0 to 1. */
  private time = 1

  /** @param calm the time of the way with the calm setting */
  constructor(start: number = FIGURE_PLACE.x, usual: TimeToken = 'motion.figures', calm: TimeToken = 'motion.shutter') {
    this.from = this.to = start
    this.usual = usual
    this.calm = calm
  }

  /** The place now. For the first choice, it is the middle of all figures, from the card slot. */
  get x(): number {
    const { from, to, time } = this
    return time === 1 ? to : from + (to - from) * time * time * (3 - 2 * time)
  }

  get target(): number {
    return this.to
  }

  get isMoving(): boolean {
    return this.time < 1
  }

  goTo(x: number) {
    if (x === this.to) return
    this.from = this.x
    this.to = x
    this.time = 0
  }

  jump(x: number) {
    this.from = this.to = x
    this.time = 1
  }

  step(seconds: number) {
    if (this.isMoving) this.time = Math.min(1, this.time + (Math.min(seconds, LONGEST_STEP) * 1000) / tokens[prefersReducedMotion() ? this.calm : this.usual])
  }
}
