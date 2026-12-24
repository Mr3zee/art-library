/** More pixels than this aren't visible, and they cost time and memory. */
export const MAX_PIXEL_RATIO = 2

export interface Quality {
  pixelRatio: number
  shadowSize: number
  /** The shadows of a motion are drawn again in each frame, or only in each third one. A still picture always has its own. */
  shadowEvery: number
  /** While the lamp gets brighter or darker, the light around the furniture changes in each frame with this number. The usual value is 1. */
  lightEvery?: number
}

/**
 * The picture of the shadows has the same size at the levels 0 to 3. Another size would change the edges of all shadows at the start and at the
 * end of each motion, and it costs only 3 to 6 percent of a frame.
 */
export const LEVELS: readonly [Quality, ...Quality[]] = [
  { pixelRatio: 2, shadowSize: 2048, shadowEvery: 1 },
  { pixelRatio: 1.5, shadowSize: 2048, shadowEvery: 1, lightEvery: 2 },
  { pixelRatio: 1.25, shadowSize: 2048, shadowEvery: 1, lightEvery: 2 },
  { pixelRatio: 1, shadowSize: 2048, shadowEvery: 1, lightEvery: 3 },
  // Only a computer that draws less than 10 frames in a second gets the next two, for example one without a graphics card.
  { pixelRatio: 0.75, shadowSize: 1024, shadowEvery: 3, lightEvery: 3 },
  { pixelRatio: 0.5, shadowSize: 1024, shadowEvery: 3, lightEvery: 3 },
]
/** The lowest level for a computer with a graphics card. Its picture has one pixel for one CSS pixel. */
const LOWEST = 3
/** On a screen with less than two pixels for one CSS pixel, a motion keeps at least this part of them. */
const LEAST_SHARE = 0.75

/**
 * The pixels for one CSS pixel at a level.
 *
 * @param most the pixels of the screen for one CSS pixel, up to `MAX_PIXEL_RATIO`
 */
export function ratioAt(level: number, most: number): number {
  const { pixelRatio } = LEVELS[level] ?? LEVELS[0]
  if (level === 0 || level > LOWEST) return Math.min(most, pixelRatio)
  // A screen with one pixel for one also needs a level that is faster.
  return Math.min(most, Math.max(LEAST_SHARE, Math.min(pixelRatio, (most * pixelRatio) / MAX_PIXEL_RATIO)))
}

/**
 * The graphics card has this time for one frame, in milliseconds. A screen with 60 Hz has 16.7 ms, and the browser needs a part of them to put the
 * page together.
 */
export const GRAPHICS_MS = 11
const SAMPLE = 24
/** A motion with longer frames isn't a motion anymore. */
const CRAWL_MS = 100
/** So many of these frames in a row aren't an accident, and fewer are enough when they already took this time. */
const CRAWL_FRAMES = 6
const CRAWL_LEAST = 3
const CRAWL_TOTAL_MS = 2000
/** Smooth groups before the first try with a higher level after such frames. They can come from another program. */
const RECOVERY_GROUPS = 2
/**
 * A group of frames with a longer mean time looks rough. On a screen with 60 Hz, a frame needs 16.7 ms or 33.3 ms, so this is one late frame
 * in five. The median says nothing about them: it is 16.7 ms until each second frame is late.
 */
const SLOW_MS = 20
/** A single longer frame, for example with a new picture, counts as this in the mean. */
const LONGEST_MS = CRAWL_MS
/** Fewer pixels help when the time of a frame gets shorter than this part. */
const HELPS = 0.85
/** One slow phase, for example the first load, has fewer groups of slow frames than this. */
const SLOW_GROUPS = 4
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
 * - It starts with the first level that the graphics card can draw in time. `start` measures it behind the shutter.
 * - It goes one level down after several groups of slow frames in a row.
 * - When the frames don't get faster then, the pixels aren't the cause, and the level comes back. Safari draws only 30
 *   frames in a second in the Low Power Mode.
 * - After a long smooth time, it tries the higher level again. Each failed try makes the next one later.
 * - With less than 10 frames in a second, it goes to the last level at once. A slow computer would need minutes for the
 *   steps.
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
  private crawling = 0
  private crawlTime = 0
  private isKept = false

  /** @param isSlow the computer has no graphics card, so it starts with the last level */
  constructor(isSlow = false) {
    if (isSlow) this.drop()
  }

  /**
   * Chooses the first level before the user sees the room.
   *
   * @param measure draws frames at a level and returns the time of one, in milliseconds
   * @param simplify makes the room itself cheaper. It comes before the first loss of pixels.
   */
  start(measure: (level: number) => number, simplify: () => void) {
    if (this.level > 0 || this.isKept || measure(0) <= GRAPHICS_MS) return
    simplify()
    for (let level = 0; level <= LOWEST; level++) {
      const time = measure(level)
      if (time > CRAWL_MS && level === LOWEST) {
        this.drop()
        return
      }
      this.level = level
      if (time <= GRAPHICS_MS) break
    }
    // The measurement showed that the higher level is too slow, so the first try comes later.
    if (this.level > 0) this.smoothLimit = SMOOTH_GROUPS * PATIENCE
  }

  /** Keeps a level, for a measurement. */
  keep(level: number) {
    this.level = level
    this.isKept = true
  }

  /** The computer has no graphics card, or it is too slow for this room. */
  get isCrawling(): boolean {
    return this.level > LOWEST
  }

  /** Forgets the last frames. Call it after a pause of the tab. */
  restart() {
    this.times.length = 0
    this.slow = 0
    this.crawling = 0
    this.crawlTime = 0
  }

  /** Takes the time of a frame that follows another one. Returns `true` when the level changed. */
  add(milliseconds: number): boolean {
    if (this.isKept) return false
    if (this.isCrawl(milliseconds)) return this.drop()
    this.times.push(Math.min(LONGEST_MS, milliseconds))
    if (this.times.length < SAMPLE) return false
    const mean = this.times.reduce((sum, time) => sum + time, 0) / SAMPLE
    this.times.length = 0
    return this.addGroup(mean)
  }

  private isCrawl(milliseconds: number): boolean {
    const isSlow = milliseconds > CRAWL_MS
    this.crawling = isSlow ? this.crawling + 1 : 0
    this.crawlTime = isSlow ? this.crawlTime + milliseconds : 0
    return this.crawling >= CRAWL_FRAMES || (this.crawling >= CRAWL_LEAST && this.crawlTime >= CRAWL_TOTAL_MS)
  }

  private drop(): boolean {
    const isTrial = this.isTrial
    this.restart()
    this.before = null
    this.smooth = 0
    const steps = LEVELS.length - 1 - this.level
    if (steps === 0) return false
    this.smoothLimit = isTrial ? Math.min(MAX_GROUPS, this.smoothLimit * PATIENCE) : RECOVERY_GROUPS
    return this.move(steps)
  }

  private addGroup(mean: number): boolean {
    if (this.before !== null) {
      this.best = Math.min(this.best, mean)
      if (++this.proofs < PROOF_GROUPS) return false
      const hasHelped = this.best < this.before * HELPS
      this.before = null
      if (!hasHelped) {
        this.slowLimit = Math.min(MAX_GROUPS, this.slowLimit * LONG_PATIENCE)
        return this.move(-1)
      }
    }
    if (mean > SLOW_MS) {
      this.smooth = 0
      if (++this.slow < this.slowLimit || this.level >= LOWEST) return false
      if (this.isTrial) this.smoothLimit = Math.min(MAX_GROUPS, this.smoothLimit * PATIENCE)
      this.before = mean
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

  private move(step: number): true {
    this.level += step
    this.slow = 0
    this.smooth = 0
    this.isTrial = false
    return true
  }
}

/** A motion that starts within this time after another one is the same gesture. */
export const REST_MS = 200

/** The picture at rest: its level, and the time without a motion before it. */
export interface Rest {
  level: number
  milliseconds: number
}

/**
 * One frame with the best level can take seconds without a graphics card, and the next motion waits for it. So the picture
 * comes only when the user really pauses, and it has one pixel for one CSS pixel. The texts are readable with it.
 */
const SLOW_REST: Rest = { level: LOWEST, milliseconds: 1000 }
const SHARP_REST: Rest = { level: 0, milliseconds: REST_MS }

/** @param isHidden nobody sees the room, so its last picture comes at once: it must be there before the shutter opens */
export function restOf(control: QualityControl, isHidden = false): Rest {
  const rest = control.isCrawling ? SLOW_REST : SHARP_REST
  return isHidden ? { ...rest, milliseconds: 0 } : rest
}

/**
 * Chooses the level that the scene shows. A lower level keeps a motion smooth, but nobody needs it in a still picture. So
 * the scene has the level of the rest while nothing moves, and the level of the quality control only in a motion.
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
  frame(isMoving: boolean, level: number, rest = SHARP_REST) {
    if (!isMoving && !this.isActive) return
    clearTimeout(this.timer)
    this.isActive = true
    if (isMoving) {
      this.show(level)
      return
    }
    this.timer = setTimeout(() => {
      this.isActive = false
      this.show(rest.level)
    }, rest.milliseconds)
  }

  /** The picture of the rest is still to come. */
  get isPending(): boolean {
    return this.isActive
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
