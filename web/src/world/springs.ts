import { prefersReducedMotion } from '../design/reducedMotion.ts'
import type { Spring as SpringToken } from '../design/schema.ts'

const STEP = 1 / 480
/** After a pause of the tab, the motion goes on instead of jumping to its end. */
const MAX_FRAME = 1 / 24
const MEAN_WEIGHT = 0.35
/** Limits that keep each allowed token stable, also for the lightest book. */
const MIN_SECONDS = 0.06
const MAX_BOUNCE = 0.75

/** A value that follows its target with inertia. A new target at any time keeps the speed. */
export class Spring {
  value: number
  target: number
  velocity = 0
  private stiffness = 1
  private damping = 1
  private readonly precision: number

  /** @param precision the smallest visible change of the value */
  constructor(value: number, precision: number, token: SpringToken, weight = MEAN_WEIGHT, weightEffect = 0) {
    this.value = value
    this.target = value
    this.precision = precision
    this.configure(token, weight, weightEffect)
  }

  /**
   * @param weight from 0 for a thin paperback to 1 for a thick folio. A heavy object starts and stops slowly, and
   * it swings less.
   */
  configure(token: SpringToken, weight = MEAN_WEIGHT, weightEffect = 0) {
    const slower = 1 + (weight - MEAN_WEIGHT) * weightEffect
    const frequency = (2 * Math.PI) / (Math.max(MIN_SECONDS, token.duration * slower) * 1.2)
    this.stiffness = frequency * frequency
    this.damping = 2 * frequency * (1 - Math.min(MAX_BOUNCE, token.bounce / slower ** 1.5))
  }

  /** Sets the target. The object goes there with its current speed. */
  aim(target: number) {
    this.target = target
  }

  jump(value: number) {
    this.value = value
    this.target = value
    this.velocity = 0
  }

  push(velocity: number) {
    if (!prefersReducedMotion()) this.velocity += velocity
  }

  get isAtRest(): boolean {
    return this.value === this.target && this.velocity === 0
  }

  /** Returns `false` when the value is at rest. */
  step(seconds: number): boolean {
    if (this.isAtRest) return false
    if (prefersReducedMotion()) {
      this.jump(this.target)
      return false
    }
    for (let left = Math.min(seconds, MAX_FRAME); left > 0; left -= STEP) {
      const part = Math.min(STEP, left)
      this.velocity += (this.stiffness * (this.target - this.value) - this.damping * this.velocity) * part
      this.value += this.velocity * part
    }
    if (Math.abs(this.target - this.value) < this.precision && Math.abs(this.velocity) < this.precision * 8) {
      this.jump(this.target)
    }
    return true
  }
}

/** Moves an object for one frame. Returns `false` when the object is at rest. */
export type Motion = (seconds: number) => boolean

/** All motions of the room. Without a motion, the room draws no frames. */
export class Motor {
  private readonly motions = new Set<Motion>()
  requestFrame: () => void = () => undefined

  start(motion: Motion) {
    if (this.motions.has(motion)) return
    this.motions.add(motion)
    this.requestFrame()
  }

  stop(motion: Motion) {
    this.motions.delete(motion)
  }

  get isMoving(): boolean {
    return this.motions.size > 0
  }

  tick(seconds: number) {
    for (const motion of this.motions) if (!motion(seconds)) this.motions.delete(motion)
    if (this.motions.size > 0) this.requestFrame()
  }
}
