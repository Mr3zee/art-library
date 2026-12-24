/** More pixels than this aren't visible, and they cost time and memory. */
export const MAX_PIXEL_RATIO = 2

export interface Quality {
  /** The most pixels for one CSS pixel. */
  pixelRatio: number
  shadowSize: number
  /** The shadows of a motion are drawn again in each frame, or only in each third one. A still picture always has its own. */
  shadowEvery: number
  /** While the lamp gets brighter or darker, the light around the furniture changes in each frame with this number. */
  lightEvery: number
}

/** Each graphics card draws this picture, in a motion too. A slow one draws fewer frames, and never a worse picture (P-123). */
export const FULL: Quality = { pixelRatio: MAX_PIXEL_RATIO, shadowSize: 2048, shadowEvery: 1, lightEvery: 1 }

/** The tests in the CI have no graphics card, see `findWebGl.ts`. No person sees these pictures (P-122). */
export const SOFTWARE_MOTION: Quality = { pixelRatio: 0.5, shadowSize: 1024, shadowEvery: 3, lightEvery: 3 }
export const SOFTWARE_REST: Quality = { pixelRatio: 1, shadowSize: 2048, shadowEvery: 1, lightEvery: 3 }

/** One picture of the rest can take a second without a graphics card, and the next motion waits for it. So it comes only in a real pause. */
export const SOFTWARE_REST_MS = 1000

/** Chooses the picture for a room without a graphics card: few pixels in a motion, and more after a pause. */
export class SoftwareQuality {
  private readonly onChange: (quality: Quality) => void
  private shown: Quality | null = null
  private isActive = false
  private timer: ReturnType<typeof setTimeout> | undefined

  /** @param onChange gets each new quality */
  constructor(onChange: (quality: Quality) => void) {
    this.onChange = onChange
  }

  /**
   * Call it after each frame. A single frame without a motion, for example for a new cover, changes nothing.
   *
   * @param isHidden nobody sees the room, so its last picture comes at once: it must be there before the shutter opens
   */
  frame(isMoving: boolean, isHidden = false) {
    if (!isMoving && !this.isActive) return
    clearTimeout(this.timer)
    this.isActive = true
    if (isMoving) {
      this.show(SOFTWARE_MOTION)
      return
    }
    this.timer = setTimeout(() => {
      this.isActive = false
      this.show(SOFTWARE_REST)
    }, isHidden ? 0 : SOFTWARE_REST_MS)
  }

  /** The picture of the rest is still to come. */
  get isPending(): boolean {
    return this.isActive
  }

  private show(quality: Quality) {
    if (this.shown === quality) return
    this.shown = quality
    this.onChange(quality)
  }

  dispose() {
    clearTimeout(this.timer)
  }
}
