/** More pixels than this aren't visible, and they cost time and memory. */
export const MAX_PIXEL_RATIO = 2

export interface Quality {
  pixelRatio: number
  shadowSize: number
}

export const LEVELS: readonly [Quality, ...Quality[]] = [
  { pixelRatio: 2, shadowSize: 2048 },
  { pixelRatio: 1.5, shadowSize: 2048 },
  { pixelRatio: 1.25, shadowSize: 1024 },
  { pixelRatio: 1, shadowSize: 1024 },
]
const SAMPLE = 24
/** A frame of a motion that is longer than this looks rough. */
const SLOW_MS = 24
const LONGEST_MS = 200
/** Fewer pixels help when the time of a frame gets shorter than this part. */
const HELPS = 0.85

/**
 * Chooses the level of the quality from the times of the frames. It goes down while the motions are slow, and not up
 * again, because it would go up and down. When the lowest level is as slow as the first one, the pixels aren't the cause:
 * Safari draws only 30 frames in a second in the Low Power Mode. The best quality comes back then, and it stays.
 */
export class QualityControl {
  level = 0
  private readonly times: number[] = []
  private first = 0
  private isDone = false

  /** Takes the time of a frame that follows another one. Returns `true` when the level changed. */
  add(milliseconds: number): boolean {
    if (this.isDone || milliseconds > LONGEST_MS) return false
    this.times.push(milliseconds)
    if (this.times.length < SAMPLE) return false
    const median = this.times.sort((a, b) => a - b)[SAMPLE / 2] ?? 0
    this.times.length = 0
    if (median <= SLOW_MS) return false
    if (this.level === 0) this.first = median
    if (this.level < LEVELS.length - 1) {
      this.level++
      return true
    }
    this.isDone = true
    if (median < this.first * HELPS) return false
    this.level = 0
    return true
  }
}
