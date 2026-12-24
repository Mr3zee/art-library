/** More pixels than this aren't visible, and they cost time and memory. */
export const MAX_PIXEL_RATIO = 2

export interface Quality {
  pixelRatio: number
  shadowSize: number
  /** While the lamp gets brighter or darker, the light around the furniture changes in each frame with this number. The usual value is 1. */
  lightEvery?: number
}

export const LEVELS: readonly [Quality, ...Quality[]] = [
  { pixelRatio: 2, shadowSize: 2048 },
  { pixelRatio: 1.5, shadowSize: 2048 },
  { pixelRatio: 1.25, shadowSize: 1024 },
  { pixelRatio: 1, shadowSize: 1024, lightEvery: 3 },
]
const SAMPLE = 24
/** A frame of a motion that is longer than this looks rough. */
const SLOW_MS = 24
const LONGEST_MS = 200
/** Fewer pixels help when the time of a frame gets shorter than this part. */
const HELPS = 0.85
/** One slow phase, for example the first load, has fewer groups of slow frames than this. */
const SLOW_GROUPS = 5
/** Groups of frames that show whether a change of the level helped. */
const PROOF_GROUPS = 2
/** Smooth groups before the next try with a higher level: about 16 seconds of motion. */
const SMOOTH_GROUPS = 40
/** After a try that didn't help, the next one needs this many times more groups. */
const PATIENCE = 4
/** The same for a lower level that didn't make the frames faster. */
const LONG_PATIENCE = 20
const MAX_GROUPS = 2000

/**
 * Chooses the level of the quality from the times of the frames.
 *
 * - It goes one level down after several groups of slow frames in a row.
 * - When the frames don't get faster then, the pixels aren't the cause, and the level comes back. Safari draws only 30
 *   frames in a second in the Low Power Mode.
 * - After a long smooth time, it tries the higher level again. Each failed try makes the next one later.
 */
export class QualityControl {
  level = 0
  private readonly times: number[] = []
  private slow = 0
  private smooth = 0
  private slowLimit = SLOW_GROUPS
  private smoothLimit = SMOOTH_GROUPS
  /** The time of a frame before the last step down, until the step is proved. */
  private before: number | null = null
  private best = Infinity
  private proofs = 0
  private isTrial = false

  /** Forgets the last frames. Call it after a pause of the tab. */
  restart() {
    this.times.length = 0
    this.slow = 0
  }

  /** Takes the time of a frame that follows another one. Returns `true` when the level changed. */
  add(milliseconds: number): boolean {
    if (milliseconds > LONGEST_MS) return false
    this.times.push(milliseconds)
    if (this.times.length < SAMPLE) return false
    const median = this.times.sort((a, b) => a - b)[SAMPLE / 2] ?? 0
    this.times.length = 0
    return this.addGroup(median)
  }

  private addGroup(median: number): boolean {
    if (this.before !== null) {
      this.best = Math.min(this.best, median)
      if (++this.proofs < PROOF_GROUPS) return false
      const hasHelped = this.best < this.before * HELPS
      this.before = null
      if (!hasHelped) {
        this.slowLimit = Math.min(MAX_GROUPS, this.slowLimit * LONG_PATIENCE)
        return this.move(-1)
      }
    }
    if (median > SLOW_MS) {
      this.smooth = 0
      if (++this.slow < this.slowLimit || this.level === LEVELS.length - 1) return false
      if (this.isTrial) this.smoothLimit = Math.min(MAX_GROUPS, this.smoothLimit * PATIENCE)
      this.before = median
      this.best = Infinity
      this.proofs = 0
      return this.move(1)
    }
    this.slow = 0
    if (this.level === 0 || ++this.smooth < this.smoothLimit) return false
    this.move(-1)
    this.isTrial = true
    return true
  }

  private move(step: 1 | -1): true {
    this.level += step
    this.slow = 0
    this.smooth = 0
    this.isTrial = false
    return true
  }
}

/** A motion that starts within this time after another one is the same gesture. */
export const REST_MS = 200

/**
 * Chooses the level that the scene shows. A lower level keeps a motion smooth, but nobody needs it in a still picture. So
 * the scene has the best level at rest, and the level of the quality control only while something moves.
 */
export class SharpRest {
  private readonly onChange: (level: number) => void
  private shown = 0
  private isActive = false
  private timer: ReturnType<typeof setTimeout> | undefined

  /** @param onChange gets each new level */
  constructor(onChange: (level: number) => void) {
    this.onChange = onChange
  }

  /**
   * Call it after each frame. A single frame without a motion, for example for a new cover, changes nothing.
   *
   * @param level the level of the quality control
   */
  frame(isMoving: boolean, level: number) {
    if (!isMoving && !this.isActive) return
    clearTimeout(this.timer)
    this.isActive = true
    if (isMoving) {
      this.show(level)
      return
    }
    this.timer = setTimeout(() => {
      this.isActive = false
      this.show(0)
    }, REST_MS)
  }

  private show(level: number) {
    if (this.shown === level) return
    this.shown = level
    this.onChange(level)
  }

  dispose() {
    clearTimeout(this.timer)
  }
}
