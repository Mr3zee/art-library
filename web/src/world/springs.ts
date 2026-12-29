import { prefersReducedMotion } from '../design/reducedMotion.ts'
import type { Spring as SpringToken } from '../design/schema.ts'

const STEP = 1 / 480
/** The longest step of a motion, in seconds. A slow frame has several steps, so it goes the same way as fast ones. */
const LONGEST_STEP = 1 / 24
/**
 * The most time that a motion goes on in one frame, in seconds. A slow computer shows a motion in fewer frames, but in enough
 * of them to see all of it. After a pause of the tab, the motion goes on instead of jumping to its end.
 */
const LONGEST_FRAME = 1 / 10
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

  /** Something is in the way of the motion. The target stays. */
  hold(value: number, velocity: number) {
    this.value = value
    this.velocity = velocity
  }

  push(velocity: number) {
    if (!prefersReducedMotion()) this.velocity += velocity
  }

  get isAtRest(): boolean {
    return this.value === this.target && this.velocity === 0
  }

  /** Where the force of the spring pulls now. A spring with a soft start needs the time of the step. */
  protected goal: (seconds: number) => number = () => this.target

  /** Returns `false` when the value is at rest. */
  step(seconds: number): boolean {
    if (this.isAtRest) return false
    if (prefersReducedMotion()) {
      this.jump(this.target)
      return false
    }
    for (let left = Math.min(seconds, LONGEST_STEP); left > 0; left -= STEP) {
      const part = Math.min(STEP, left)
      this.velocity += (this.stiffness * (this.goal(part) - this.value) - this.damping * this.velocity) * part
      this.value += this.velocity * part
    }
    if (Math.abs(this.target - this.value) < this.precision && Math.abs(this.velocity) < this.precision * 8) {
      this.jump(this.target)
    }
    return true
  }
}

/**
 * A spring that starts softly: a hand takes the thing before it moves. A usual spring has its largest force in its first moment, so a paper
 * would be at a half of its way after a few frames.
 */
export class SoftSpring extends Spring {
  private takeSeconds: number
  private from: number
  private time = 0

  /** @param takeMs the time until the full force */
  constructor(value: number, precision: number, token: SpringToken, takeMs: number) {
    super(value, precision, token)
    this.from = value
    this.takeSeconds = takeMs / 1000
  }

  override aim(target: number) {
    if (target !== this.target) {
      this.from = this.value
      this.time = 0
    }
    super.aim(target)
  }

  /** Another time until the full force, for the next ways. */
  setTake(takeMs: number) {
    this.takeSeconds = takeMs / 1000
  }

  /** The full force from now on, without the soft start. */
  takeAtOnce() {
    this.time = this.takeSeconds
  }

  protected override readonly goal = (seconds: number): number => {
    this.time = Math.min(this.takeSeconds, this.time + seconds)
    const share = this.time / this.takeSeconds
    return this.from + (this.target - this.from) * share * share * (3 - 2 * share)
  }
}

/**
 * A value that goes to its target at one speed, and is there at a known time. The steps of a longer motion share this time, and each step has its own soft
 * start and end. A spring would go through the steps in the middle too fast, and wait long at the end.
 */
export class Glide extends Spring {
  private readonly seconds: number
  /** A motion that a hand waits for is faster by this. */
  pace = 1

  /** @param seconds the time from 0 to 1 */
  constructor(value: number, seconds: number) {
    super(value, 0, { duration: seconds, bounce: 0 })
    this.seconds = seconds
  }

  override step(seconds: number): boolean {
    if (this.isAtRest) return false
    const way = this.target - this.value
    const most = (seconds * this.pace) / this.seconds
    if (prefersReducedMotion() || Math.abs(way) <= most) this.jump(this.target)
    else this.value += Math.sign(way) * most
    return true
  }
}

/** Moves an object for one frame. Returns `false` when the object is at rest. */
export type Motion = (seconds: number) => boolean

/** A small motion looks the same with 60 frames in a second, also on a screen that can show more. */
const SMALL_FRAME_MS = 9
/** A screen with more than 75 frames in a second. */
const FAST_FRAME_MS = 13
const FAST_FRAMES = 6
/** The time for the hidden motions in one frame. */
const HURRY_MS = 8

/** All motions of the room. Without a motion, the room draws no frames. */
export class Motor {
  /** The value is `true` for a small motion. */
  private readonly motions = new Map<Motion, boolean>()
  /** Other motions follow these ones, so these ones are the first in each frame. */
  private readonly leading = new Set<Motion>()
  /** Nobody sees the room, so each motion goes to its end in a few frames. */
  isHurried = false
  /** The number of the frame. A hurried frame has many steps, so a motion with work for the graphics card can do it one time. */
  frame = 0
  private fastFrames = 0
  private isLimited = false
  private isTicking = false
  private isFrameFull = false
  private timer: ReturnType<typeof setTimeout> | undefined
  requestFrame: () => void = () => undefined

  /** @param isSmall the motion doesn't need more than 60 frames in a second: a tip, a ribbon, or the lever */
  start(motion: Motion, isSmall = false) {
    const before = this.motions.get(motion)
    this.motions.set(motion, isSmall && before !== false)
    if (before === undefined && (!isSmall || this.timer === undefined)) this.redraw()
  }

  /** The motion comes before the other ones in each frame, because they read its value. */
  lead(motion: Motion) {
    this.leading.add(motion)
  }

  /** Draws the next frame without the limit. A change during a tick is in the frame of this tick. */
  redraw() {
    if (this.isTicking) return
    clearTimeout(this.timer)
    this.timer = undefined
    this.requestFrame()
  }

  stop(motion: Motion) {
    this.motions.delete(motion)
  }

  get isMoving(): boolean {
    return this.motions.size > 0
  }

  /**
   * The next picture must show this moment. A slow frame has several steps, and the ones after this step don't come. A thing calls it when it stops
   * where it can change, because a change that nobody may see needs a picture of the stop.
   */
  endFrame() {
    this.isFrameFull = true
  }

  /** @param frameMs the time since the last frame of the same motion, or 0 after a rest */
  tick(seconds: number, frameMs = 0) {
    const start = performance.now()
    clearTimeout(this.timer)
    this.timer = undefined
    // Only the frames without the limit show how fast the screen is.
    if (frameMs > 0 && !this.isLimited) this.fastFrames = frameMs < FAST_FRAME_MS ? Math.min(FAST_FRAMES, this.fastFrames + 1) : Math.max(0, this.fastFrames - 1)
    this.isTicking = true
    this.isFrameFull = false
    this.frame++
    // Behind the shutter, the time of the frame doesn't matter: the motions go on until they end or the frame gets long.
    let left = Math.min(seconds, LONGEST_FRAME)
    do {
      const step = this.isHurried ? LONGEST_STEP : Math.min(left, LONGEST_STEP)
      for (const motion of this.leading) if (this.motions.has(motion) && !motion(step)) this.motions.delete(motion)
      for (const motion of this.motions.keys()) if (!this.leading.has(motion) && !motion(step)) this.motions.delete(motion)
      left -= step
    } while (this.motions.size > 0 && (this.isHurried ? performance.now() - start < HURRY_MS : left > 1e-6 && !this.isFrameFull))
    this.isTicking = false
    this.isLimited = this.fastFrames === FAST_FRAMES && this.motions.size > 0 && [...this.motions.values()].every(Boolean)
    if (this.motions.size === 0) return
    if (!this.isLimited) {
      this.requestFrame()
      return
    }
    // The next frame of the screen comes too early, so the request waits until it is over.
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.requestFrame()
    }, Math.max(0, SMALL_FRAME_MS - (performance.now() - start)))
  }

  dispose() {
    clearTimeout(this.timer)
    this.timer = undefined
    this.motions.clear()
  }
}
