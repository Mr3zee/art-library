import { prefersReducedMotion } from '../design/reducedMotion.ts'
import { Spring, type Motor } from './springs.ts'

/** A wheel or a finger that moves this part of a shelf is one step. */
const STEP_SHARE = 0.36
/** A pause after which a small rest of a wheel motion is forgotten. */
const PAUSE_MS = 220
/** The speed of the shelves with the lever at its end, in shelves for one second. */
const FULL_SPEED = 5

/**
 * The shelves travel through the case like a lift. This is the only owner of their position: the lever, the wheel, the
 * finger, the keys, and a book near the edge all drive it. The shelves always come to rest on a whole shelf.
 */
export class Travel {
  private readonly spring: Spring
  private readonly motor: Motor
  private readonly onMove: () => void
  private row = 1
  private rows = 0
  /** The shelf where the travel ends. */
  private goal = 0
  private pull = 0
  private rest = 0
  private restAt = 0
  private passed = 0
  /** Called when the shelves have a new goal. */
  onGoal: (shelf: number) => void = () => undefined
  /** Called when the shelves jump, for a user who wants less motion. */
  onJump: () => void = () => undefined
  /** Called when a shelf passes the edge of the case, and when the shelves come to rest. */
  onPass: () => void = () => undefined
  onStop: () => void = () => undefined

  /** @param seconds the time of a step to the next shelf */
  constructor(motor: Motor, seconds: number, onMove: () => void) {
    this.spring = new Spring(0, 0.02, { duration: seconds, bounce: 0 })
    this.motor = motor
    this.onMove = onMove
  }

  /** The way of the shelves in millimeters. It is outside of React, because it changes in each frame. */
  get position(): number {
    return this.spring.value
  }

  get target(): number {
    return this.goal * this.row
  }

  get limit(): number {
    return this.rows * this.row
  }

  /** The number of the first visible shelf, and the largest one. */
  get shelf(): number {
    return this.goal
  }

  get lastShelf(): number {
    return this.rows
  }

  /** From -1 for a fast way up to 1 for a fast way down. The lever shows it. */
  get speed(): number {
    return Math.max(-1, Math.min(1, this.spring.velocity / (this.row * FULL_SPEED)))
  }

  /** The library has another number of boards. The visible boards stay. */
  setLimit(row: number, hiddenRows: number) {
    this.row = row
    this.rows = Math.max(0, hiddenRows)
    if (this.goal > this.rows) this.goTo(this.rows)
  }

  goTo(shelf: number) {
    const goal = Math.max(0, Math.min(this.rows, Math.round(shelf)))
    this.pull = 0
    if (goal === this.goal && this.spring.target === goal * this.row) return
    if (goal !== this.goal) {
      this.goal = goal
      this.onGoal(goal)
    }
    if (prefersReducedMotion()) this.onJump()
    this.spring.aim(goal * this.row)
    this.motor.start(this.step)
  }

  stepBy(count: number) {
    this.goTo(this.goal + count)
  }

  /** Moves until a board is in the view. A board in the view doesn't move. */
  reveal(board: number, visibleRows: number) {
    if (board < this.goal) this.goTo(board)
    else if (board > this.goal + visibleRows - 1) this.goTo(board - visibleRows + 1)
  }

  /** The wheel, the trackpad, or a finger moved. Small motions add up to steps, and a fast one passes several shelves. */
  push(distance: number) {
    const now = performance.now()
    if (now - this.restAt > PAUSE_MS || Math.sign(distance) !== Math.sign(this.rest)) this.rest = 0
    this.restAt = now
    this.rest += distance
    const steps = Math.trunc(this.rest / (this.row * STEP_SHARE))
    if (steps === 0) return
    this.rest -= steps * this.row * STEP_SHARE
    this.stepBy(steps)
  }

  /** The lever is out of its middle, from -1 to 1. With 0, the shelves go on to the next whole shelf. */
  drive(pull: number) {
    if (pull === 0) {
      if (this.pull === 0) return
      const share = this.spring.value / this.row
      this.goTo(this.pull > 0 ? Math.ceil(share - 0.08) : Math.floor(share + 0.08))
      return
    }
    this.pull = pull
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    if (this.pull !== 0) {
      // A small pull is slow, and the end of the lever is fast.
      const speed = this.pull * Math.abs(this.pull) * FULL_SPEED * this.row
      const next = Math.max(0, Math.min(this.limit, this.spring.target + speed * Math.min(seconds, 0.04)))
      this.spring.aim(next)
      const goal = Math.round(next / this.row)
      if (goal !== this.goal) {
        this.goal = goal
        this.onGoal(goal)
      }
    }
    const isMoving = this.spring.step(seconds)
    this.onMove()
    const passed = Math.round(this.spring.value / this.row)
    if (passed !== this.passed) {
      this.passed = passed
      this.onPass()
    }
    if (!isMoving && this.pull === 0) {
      this.onStop()
      return false
    }
    // At the last shelf, the lever has nothing to move.
    return isMoving || (this.pull > 0 ? this.spring.target < this.limit : this.spring.target > 0)
  }

  /** Goes to a position without a motion, for the tests. */
  jumpTo(position: number) {
    this.goal = Math.round(Math.min(this.limit, Math.max(0, position)) / this.row)
    this.spring.jump(this.target)
    this.onMove()
  }

  dispose() {
    this.motor.stop(this.step)
  }
}
