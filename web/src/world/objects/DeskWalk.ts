import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { tokens } from '../../design/design.ts'

/** The unit of time for the walk: a walk of 900 mm takes about three times as long as a look to another place. */
const { duration: BEAT } = tokens['motion.camera']
/**
 * The way from the card to the left is the run of a small weight: a short start, and then it gets a little faster. On each other way, the reader goes with an
 * even speed: back to the card, the reader pulls the weight up, and at the right of the card there is no weight. `gain` is the speed after one beat, `start` the speed after the first moment, and `most` the largest one, all in millimeters in one beat.
 */
const FALL = { start: 270, gain: 95, most: 500 }
const DRAW = { start: 390, gain: 0, most: 390 }
const FIRST = 1100
/** How the walk ends: the largest change of the speed, and the last soft part. */
const END = { brake: 900, soft: 14 }
const STEP = 1 / 480
/** The same as for a spring: a slow frame shows a slower walk and no jump. */
const LONGEST_STEP = 1 / 24
const PRECISION = 0.15

/**
 * The walk of the reader along the desk. The value is the place of the board in the middle of the view, in millimeters:
 * the card slot is at 0, the keeper's side is at its left, and the figures of the rooms are at its right.
 */
export class DeskWalk {
  /** Where the reader wants to be. The walk starts when nothing is in its way. */
  wanted = 0
  private place = 0
  /** In millimeters in one beat. */
  private speed = 0

  get x(): number {
    return this.place
  }

  /** The card slot is in front of the reader and stays there. */
  get isHome(): boolean {
    return this.wanted === 0 && this.place === 0
  }

  get isMoving(): boolean {
    return this.place !== this.wanted
  }

  goTo(x: number) {
    this.wanted = x
  }

  jump(x: number) {
    this.wanted = x
    this.place = x
    this.speed = 0
  }

  /** @param isFree nothing on the desk top or in front of it is in the way. Returns `true` when the place changed */
  step(seconds: number, isFree: boolean): boolean {
    if (!isFree || !this.isMoving) return false
    if (prefersReducedMotion()) this.jump(this.wanted)
    for (let left = Math.min(seconds, LONGEST_STEP); left > 0; left -= STEP) this.go(Math.min(STEP, left) / BEAT)
    return true
  }

  /** @param time in beats */
  private go(time: number) {
    const rest = this.wanted - this.place
    const side = Math.sign(rest)
    const { start, gain, most } = side < 0 && this.place <= 0 ? FALL : DRAW
    // A reader who turns around first loses the speed of the other direction.
    const speed = this.speed * side
    const limit = Math.min(most, Math.sqrt(2 * END.brake * Math.abs(rest)), END.soft * Math.abs(rest))
    this.speed = side * Math.min(limit, speed + (speed < start ? FIRST : gain) * time)
    this.place += this.speed * time
    if (Math.abs(this.wanted - this.place) < PRECISION) this.jump(this.wanted)
  }
}
