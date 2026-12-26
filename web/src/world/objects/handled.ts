import type { Spring as SpringToken } from '../../design/schema.ts'
import { Spring } from '../springs.ts'

/** A thing in a hand. The hand moves as a spring, and the thing follows it, so the thing starts as softly as it stops, also when it turns back on its way. */
export class Handled {
  private readonly hand: Spring
  private readonly thing: Spring

  constructor(value: number, precision: number, token: SpringToken) {
    this.hand = new Spring(value, precision, token)
    this.thing = new Spring(value, precision, token)
  }

  get value(): number {
    return this.thing.value
  }

  get target(): number {
    return this.hand.target
  }

  get isAtRest(): boolean {
    return this.hand.isAtRest && this.thing.value === this.hand.value && this.thing.isAtRest
  }

  aim(target: number) {
    this.hand.aim(target)
  }

  jump(value: number) {
    this.hand.jump(value)
    this.thing.jump(value)
  }

  /** Returns `false` when the thing is at rest. */
  step(seconds: number): boolean {
    this.hand.step(seconds)
    this.thing.aim(this.hand.value)
    this.thing.step(seconds)
    return !this.isAtRest
  }
}
