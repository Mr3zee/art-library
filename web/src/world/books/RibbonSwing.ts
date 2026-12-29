import type { Spring as SpringToken } from '../../design/schema.ts'
import { Spring } from '../springs.ts'

/** The swing for a change of the speed by 1 mm/s. */
const PUSH = 0.012
const MOST = 0.7
/** Silk feels a stop of its book some moments later, so the push of a hard stop comes in parts. In mm/s for a second. */
const MOST_CHANGE = 7000

/**
 * The end of a ribbon is a small pendulum at the foot of its book. Each edition has its own time and its own push, always the same ones, so the ribbons of
 * a moving stack don't swing together.
 */
export class RibbonSwing {
  private readonly spring: Spring
  private readonly push: number
  private lastX: number | null = null
  private speed = 0

  /** @param chances two values from 0 to 1 that belong to the edition */
  constructor({ duration, bounce }: SpringToken, chances: readonly [number, number]) {
    this.spring = new Spring(0, 0.015, { duration: duration * (0.7 + 0.65 * chances[0]), bounce })
    this.push = PUSH * (0.55 + 0.9 * chances[1])
  }

  /** The angle of the end of the silk, in radians. */
  get value(): number {
    return this.spring.value
  }

  /** The book has another place without a way. */
  jumpTo(x: number) {
    this.lastX = x
  }

  step(x: number, seconds: number): boolean {
    const wanted = seconds > 0 ? (x - (this.lastX ?? x)) / Math.max(seconds, 1 / 240) : 0
    this.lastX = x
    const most = MOST_CHANGE * seconds
    const change = Math.max(-most, Math.min(most, wanted - this.speed))
    this.speed += change
    if (Math.abs(change) > 0.5) this.spring.push(-change * this.push)
    this.spring.value = Math.max(-MOST, Math.min(MOST, this.spring.value))
    return this.spring.step(seconds)
  }
}
