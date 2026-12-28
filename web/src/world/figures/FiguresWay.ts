import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { FIGURE_PLACE } from './figurePlan.ts'

/** The same limit as for a spring: after a slow frame, the figures show a slower way and no jump. */
const LONGEST_STEP = 1 / 24

/**
 * The way of the figures along the desk, for the first choice (P-277): from outside of the view to the middle, and back to their place at the right. They are heavy,
 * so they start and stop slowly.
 *
 * With the calm setting, the way is the same and faster, because a motion of the room is always complete.
 */
export class FiguresWay {
  private from: number = FIGURE_PLACE.x
  private to: number = FIGURE_PLACE.x
  /** The part of the time that is over, from 0 to 1. */
  private time = 1

  /** The middle of all figures, from the card slot. */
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
    if (this.isMoving) this.time = Math.min(1, this.time + (Math.min(seconds, LONGEST_STEP) * 1000) / tokens[prefersReducedMotion() ? 'motion.shutter' : 'motion.figures'])
  }
}
