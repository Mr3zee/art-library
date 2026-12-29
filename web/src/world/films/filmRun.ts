import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { smooth } from '../books/pose.ts'

/**
 * The leader needs this time from the reel to its place, in seconds. The reel makes one complete turn meanwhile and has five equal spokes. So it must
 * turn less than half of the angle between two spokes from one picture to the next: with more, the eye sees it turn against the film.
 */
export const FILM_SECONDS = 1.3
/** The hand needs this time to get the film to its speed, in seconds. */
const TAKE_SECONDS = 0.06
/** So long before the film is on the reel, the card and the lid can start on their way back. They reach the way of the film only after that. */
const LEAD_SECONDS = 0.3

/** At its end, a little too much film comes off the reel, and the reel takes it back. In parts of the length of the leader. */
const settle = (share: number) => (share > 0 && share < 1 ? 0.014 * Math.sin(share * Math.PI) ** 2 : 0)

/** The way of the leader out of the can and back. It has its own time, because the spring of the lid is much too fast for the reel. */
export class FilmRun {
  private time = 0
  private speed = 0
  private target: 0 | 1 = 0

  /** The part of the leader that is off the reel. */
  get share(): number {
    return smooth(0, 1, this.time) + settle((this.time - 0.75) / 0.25)
  }

  get isAtRest(): boolean {
    return this.time === this.target
  }

  get isOut(): boolean {
    return this.time === 1
  }

  /** The other parts of the can can start on their way back. */
  get isNearlyHome(): boolean {
    return this.target === 0 && this.time * FILM_SECONDS <= LEAD_SECONDS
  }

  get isHome(): boolean {
    return this.time === 0
  }

  aim(target: 0 | 1) {
    this.target = target
  }

  jump(target: 0 | 1) {
    this.time = this.target = target
    this.speed = 0
  }

  step(seconds: number) {
    if (this.time === this.target) return
    if (prefersReducedMotion()) {
      this.jump(this.target)
      return
    }
    const wanted = (this.target === 1 ? 1 : -1) / FILM_SECONDS
    this.speed += (wanted - this.speed) * Math.min(1, seconds / TAKE_SECONDS)
    this.time = Math.min(1, Math.max(0, this.time + this.speed * seconds))
    if (this.time === this.target) this.speed = 0
  }
}
