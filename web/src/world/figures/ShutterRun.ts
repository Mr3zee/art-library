import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'

/** The shutter stays down for this time, so the eye sees that it is shut. */
const SHUT_MS = 120
/** The same limit as for a spring: after a slow frame, the shutter shows a slower way and no jump. */
const LONGEST_STEP = 1 / 24

/**
 * The way of the shutter behind the desk: down, a short stop, and up. The room changes only while the shutter is completely down, and only after a frame has shown
 * it there. A change can take time, for example a room that loads. The shutter stays down until its end.
 *
 * With the calm setting, the shutter has the same phases, but it fades at its place (P-311): `moment` is then the part of the room that shows through it.
 */
export class ShutterRun {
  private phase: 'up' | 'falls' | 'shut' | 'rises' = 'up'
  /** This way is a fade. A setting that changes during the way counts for the next one, so the shutter never jumps. */
  isFading = false
  /** The time in the current phase, in seconds. */
  private time = 0
  /** What changes behind the shutter. A second change while it is shut or on its way down goes along. */
  private changes: (() => void | Promise<void>)[] = []
  /** The number of changes that aren't complete yet. */
  private open = 0
  private ends: (() => void)[] = []

  /** The place on the way up: 0 is completely down, and 1 is above the view. It goes evenly, and the form of the motion comes from `liftOf`. */
  get moment(): number {
    const share = Math.min(1, this.time / this.seconds)
    return { up: 1, falls: 1 - share, shut: 0, rises: share }[this.phase]
  }

  get isMoving(): boolean {
    return this.phase !== 'up'
  }

  private get seconds(): number {
    return tokens[this.isFading ? 'motion.fade' : 'motion.shutter'] / 1000
  }

  /** Nothing moves: the shutter is down, and it waits for a change. */
  get isWaiting(): boolean {
    return this.phase === 'shut' && this.open > 0
  }

  /** Runs when a change is complete, so the shutter can go up. */
  onReady: () => void = () => undefined

  /** @param change runs behind the shutter @param onUp runs when the shutter is out of the view again */
  start(change: () => void | Promise<void>, onUp: () => void) {
    this.changes.push(change)
    this.ends.push(onUp)
    if (this.phase === 'up') {
      this.isFading = prefersReducedMotion()
      this.enter('falls')
    } else if (this.phase === 'rises') {
      // The shutter turns around at the same place.
      const left = Math.max(0, 1 - this.time / this.seconds)
      this.enter('falls')
      this.time = left * this.seconds
    }
  }

  private run(change: () => void | Promise<void>) {
    const work = change()
    if (!work) return
    this.open++
    void work.finally(() => {
      this.open--
      if (this.open === 0) this.onReady()
    })
  }

  private enter(phase: ShutterRun['phase']) {
    this.phase = phase
    this.time = 0
  }

  /** The shutter goes away before its end, so the room gets everything that waits for it. */
  finish() {
    this.enter('up')
    for (const change of this.changes.splice(0)) this.run(change)
    for (const end of this.ends.splice(0)) end()
  }

  /** @returns `false` when the shutter is out of the view and nothing waits */
  step(seconds: number): boolean {
    if (this.phase === 'up') return false
    const before = this.phase
    this.time += Math.min(seconds, LONGEST_STEP)
    if (before === 'falls' && this.time >= this.seconds) this.enter('shut')
    else if (before === 'shut') {
      // The last frame showed the shutter completely down.
      for (const change of this.changes.splice(0)) this.run(change)
      if (this.open === 0 && this.time >= SHUT_MS / 1000) this.enter('rises')
    } else if (before === 'rises' && this.time >= this.seconds) {
      this.enter('up')
      for (const end of this.ends.splice(0)) end()
    }
    return this.isMoving
  }
}
