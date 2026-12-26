import type { Spring as SpringToken } from '../../design/schema.ts'
import { Spring } from '../springs.ts'

/**
 * A thing in a hand. The hand moves as a spring, and the thing follows it, so the thing starts softly, also when it turns back on its way.
 *
 * The hand wants to go a little further than the end. So the thing arrives there with the rest of its speed and lies down, and it doesn't creep.
 */
export class Handled {
  target: number
  private readonly hand: Spring
  private readonly thing: Spring
  private readonly over: number

  /** @param over the way that the hand goes further than the end, in parts of the way of the thing */
  constructor(value: number, precision: number, token: SpringToken, over = 0) {
    this.target = value
    this.over = over
    this.hand = new Spring(value, precision, token)
    this.thing = new Spring(value, precision, token)
  }

  get value(): number {
    return this.thing.value
  }

  get isAtRest(): boolean {
    return this.thing.value === this.target && this.thing.isAtRest
  }

  aim(target: number) {
    this.target = target
    this.hand.aim(target + Math.sign(target - this.thing.value) * this.over)
  }

  jump(value: number) {
    this.target = value
    this.hand.jump(value)
    this.thing.jump(value)
  }

  /** Returns `false` when the thing is at rest. */
  step(seconds: number): boolean {
    if (this.isAtRest && this.hand.value === this.target) return false
    const side = Math.sign(this.target - this.thing.value)
    this.hand.step(seconds)
    this.thing.aim(this.hand.value)
    this.thing.step(seconds)
    const isThere = Math.sign(this.target - this.thing.value) !== side
    if (isThere || (this.hand.isAtRest && this.thing.isAtRest)) this.jump(this.target)
    return !this.isAtRest
  }
}
