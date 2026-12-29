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
 * With the calm setting, the first step is the complete way (P-311).
 */
export class FiguresWay {
  private from: number
  private to: number
  private readonly duration: TimeToken
  /** The part of the time that is over, from 0 to 1. */
  private time = 1

  constructor(start: number = FIGURE_PLACE.x, duration: TimeToken = 'motion.figures') {
    this.from = this.to = start
    this.duration = duration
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
    if (!this.isMoving) return
    this.time = prefersReducedMotion() ? 1 : Math.min(1, this.time + (Math.min(seconds, LONGEST_STEP) * 1000) / tokens[this.duration])
  }
}
