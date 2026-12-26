import { tokens } from '../../design/design.ts'
import { Spring } from '../springs.ts'

/** A walk of 900 mm takes longer than a look to another place. */
const WALK = { duration: tokens['motion.camera'].duration * 1.6, bounce: 0 }

/**
 * The walk of the reader along the desk. The value is the place of the board in the middle of the view, in millimeters:
 * the card slot is at 0, and the keeper's side is at its left.
 */
export class DeskWalk {
  private readonly along = new Spring(0, 0.05, WALK)
  /** Where the reader wants to be. The walk starts when nothing is in its way. */
  wanted = 0

  get x(): number {
    return this.along.value
  }

  /** The card slot is in front of the reader and stays there. */
  get isHome(): boolean {
    return this.wanted === 0 && this.along.value === 0
  }

  get isMoving(): boolean {
    return !this.along.isAtRest || this.along.value !== this.wanted
  }

  goTo(x: number) {
    this.wanted = x
  }

  jump(x: number) {
    this.wanted = x
    this.along.jump(x)
  }

  /** @param isFree nothing on the desk top or in front of it is in the way. Returns `true` when the place changed */
  step(seconds: number, isFree: boolean): boolean {
    if (!isFree || !this.isMoving) return false
    this.along.aim(this.wanted)
    this.along.step(seconds)
    return true
  }
}
