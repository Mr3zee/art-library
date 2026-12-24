import { prefersReducedMotion } from '../design/reducedMotion.ts'
import { Spring, type Motor } from './springs.ts'

/** A wheel that moves this part of a shelf is one step. */
const STEP_SHARE = 0.36
/** A pause after which a small rest of a wheel motion is forgotten. */
const PAUSE_MS = 220
/** The speed of the shelves with the lever at its end, in shelves for one second. */
const FULL_SPEED = 5
/** Below this speed, in shelves for one second, a reader can read the spines while they pass. */
const READABLE_SPEED = 1.3
/** The goal is really the end of the travel when no input changed it for this time. */
const GOAL_MS = 60
/** The speed of a finger comes from its last moves in this time. A finger that waited has no speed. */
const FINGER_MS = 80
/** The shelves go on after a flick as far as the finger would come in this time, in seconds. */
const GLIDE = 0.22
/** A flick with this speed, in shelves for one second, passes at least one shelf. */
const FLICK_SPEED = 0.9
/** The fastest flick, in shelves for one second. */
const MAX_FLICK_SPEED = 14

/**
 * The shelves travel through the case like a lift. This is the only owner of their position: the lever, the wheel, the
 * finger, the keys, and a book near the edge all drive it. The shelves always come to rest on a whole shelf.
 */
export class Travel {
  private readonly spring: Spring
  private readonly stiffness: number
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
  private goalAt = -Infinity
  /** The last moves of the finger that holds the shelves, or `null`. */
  private finger: { at: number; position: number }[] | null = null
  private isStopped = true
  /** Called when the shelves have a new goal. */
  onGoal: (shelf: number) => void = () => undefined
  /** Called when the shelves jump, for a user who wants less motion. */
  onJump: () => void = () => undefined
  /** Called when a shelf passes the edge of the case, and when the shelves come to rest. */
  onPass: () => void = () => undefined
  onStop: () => void = () => undefined
  /** The shelves stay where they are while a book from the hand goes in. */
  isHeld: () => boolean = () => false

  /** @param seconds the time of a step to the next shelf */
  constructor(motor: Motor, seconds: number, onMove: () => void) {
    this.spring = new Spring(0, 0.25, { duration: seconds, bounce: 0 })
    this.stiffness = (2 * Math.PI) / (seconds * 1.2)
    this.motor = motor
    this.onMove = onMove
    motor.lead(this.step)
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

  get isMoving(): boolean {
    return !this.isStopped
  }

  /** A finger is on the shelves, so they can stay between two stops. */
  get isUnderFinger(): boolean {
    return this.finger !== null
  }

  /** The user wants other shelves, but they are held. */
  get isWaiting(): boolean {
    return !this.isStopped && !this.finger && this.spring.velocity === 0 && !(this.spring.isAtRest && this.pull === 0) && this.isHeld()
  }

  /** From -1 for a fast way up to 1 for a fast way down. The lever shows it. */
  get speed(): number {
    return Math.max(-1, Math.min(1, this.spring.velocity / (this.row * FULL_SPEED)))
  }

  /**
   * The first shelf at the end of the travel, or `null` while the shelves pass too fast to read and their end isn't known.
   */
  get stop(): number | null {
    if (this.pull !== 0 || this.finger) return Math.abs(this.spring.velocity) < READABLE_SPEED * this.row ? this.goal : null
    return Math.abs(this.target - this.spring.value) <= this.row || performance.now() - this.goalAt >= GOAL_MS ? this.goal : null
  }

  /** A pull at the last shelf in its direction moves nothing. */
  canMove(pull: number): boolean {
    return pull > 0 ? this.spring.target < this.limit : pull < 0 && this.spring.target > 0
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
    this.finger = null
    if (goal === this.goal && this.spring.target === goal * this.row && this.isStopped) return
    this.setGoal(goal)
    if (prefersReducedMotion()) this.onJump()
    this.spring.aim(goal * this.row)
    this.start()
  }

  private setGoal(goal: number) {
    if (goal === this.goal) return
    this.goal = goal
    this.goalAt = performance.now()
    this.onGoal(goal)
  }

  private start() {
    this.isStopped = false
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

  /** The wheel or the trackpad moved. Small motions add up to steps, and a fast one passes several shelves. */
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
      // The way that the shelves need to stop without a swing over their goal.
      const way = this.spring.velocity / this.stiffness / this.row
      this.goTo(this.pull > 0 ? Math.ceil(share + way - 0.08) : Math.floor(share + way + 0.08))
      return
    }
    this.pull = pull
    this.finger = null
    if (this.canMove(pull)) this.start()
  }

  /** A finger holds the shelves and moves them by this distance. */
  follow(distance: number) {
    if (this.isStopped && this.isHeld()) return
    const now = performance.now()
    this.pull = 0
    this.finger ??= [{ at: now, position: this.spring.value }]
    const position = Math.max(0, Math.min(this.limit, this.spring.value + distance))
    this.spring.jump(position)
    this.finger.push({ at: now, position })
    this.spring.velocity = this.fingerSpeed(now)
    this.setGoal(Math.round(position / this.row))
    this.start()
  }

  private fingerSpeed(now: number): number {
    const moves = this.finger?.filter(({ at }) => now - at <= FINGER_MS) ?? []
    const [first, last] = [moves[0], moves.at(-1)]
    return first && last && last.at > first.at ? (last.position - first.position) / ((last.at - first.at) / 1000) : 0
  }

  /** The finger lets the shelves go. They glide on with their speed and come to rest on a whole shelf. */
  release() {
    if (!this.finger) return
    const fastest = MAX_FLICK_SPEED * this.row
    const speed = Math.max(-fastest, Math.min(fastest, this.fingerSpeed(performance.now())))
    const share = this.spring.value / this.row
    let shelf = Math.round(share + (speed / this.row) * GLIDE)
    if (Math.abs(speed) > FLICK_SPEED * this.row) shelf = speed > 0 ? Math.max(shelf, Math.floor(share) + 1) : Math.min(shelf, Math.ceil(share) - 1)
    this.goTo(shelf)
    // With more speed than this, the shelves would swing over their stop.
    const most = Math.abs(this.target - this.spring.value) * this.stiffness
    this.spring.velocity = prefersReducedMotion() ? 0 : Math.max(-most, Math.min(most, speed))
  }

  private readonly step = (seconds: number): boolean => {
    if (this.isWaiting) return true
    if (this.pull !== 0) {
      // A small pull is slow, and the end of the lever is fast.
      const speed = this.pull * Math.abs(this.pull) * FULL_SPEED * this.row
      this.spring.aim(Math.max(0, Math.min(this.limit, this.spring.target + speed * Math.min(seconds, 0.04))))
      this.setGoal(Math.round(this.spring.target / this.row))
    }
    let isMoving: boolean
    if (this.finger) {
      // The finger is the motor. A finger that waits has no speed anymore, and the lever goes back to its middle.
      this.spring.velocity = this.fingerSpeed(performance.now())
      isMoving = this.spring.velocity !== 0
    } else isMoving = this.spring.step(seconds)
    this.onMove()
    const passed = Math.round(this.spring.value / this.row)
    if (passed !== this.passed) {
      this.passed = passed
      this.onPass()
    }
    // At the last shelf, the lever has nothing to move.
    if (isMoving || (this.pull !== 0 && this.canMove(this.pull))) return true
    if (!this.finger && !this.isStopped) {
      this.isStopped = true
      this.onStop()
    }
    return false
  }

  /** Goes to a position without a motion, for the tests. */
  jumpTo(position: number) {
    this.pull = 0
    this.finger = null
    this.goal = Math.round(Math.min(this.limit, Math.max(0, position)) / this.row)
    this.spring.jump(this.target)
    this.onMove()
  }

  dispose() {
    this.motor.stop(this.step)
  }
}
