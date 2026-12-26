import { prefersReducedMotion } from '../../design/reducedMotion.ts'

/** The part of the time in which the hands get their speed. */
const START = 0.1

/**
 * The way of a work of several steps, from 0 to 1. It goes on evenly, and each step has its own soft start and end. A spring would hurry through the
 * first steps and creep through the last one. It can turn back at any time.
 */
export class Exchange {
  value = 0
  target = 0
  private speed = 0
  private readonly seconds: number

  /** @param seconds the time for the complete way */
  constructor(seconds: number) {
    this.seconds = seconds
  }

  get isAtRest(): boolean {
    return this.value === this.target
  }

  aim(target: number) {
    this.target = target
  }

  jump(value: number) {
    this.value = this.target = value
    this.speed = 0
  }

  step(seconds: number) {
    if (this.isAtRest) return
    if (prefersReducedMotion()) {
      this.jump(this.target)
      return
    }
    const wanted = Math.sign(this.target - this.value) / this.seconds
    const change = seconds / (START * this.seconds ** 2)
    this.speed += Math.max(-change, Math.min(change, wanted - this.speed))
    const next = this.value + this.speed * seconds
    if (this.speed * wanted > 0 && (this.target - next) * wanted <= 0) this.jump(this.target)
    else this.value = Math.max(0, Math.min(1, next))
  }
}
