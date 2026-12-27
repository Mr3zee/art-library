import type { Stroke } from '../books/rubbing.ts'

/**
 * How the hand holds the rubber, in radians. `pitch`: how far the sleeve is up from the paper, so only the end of the rubber touches it. `yaw`: the
 * direction on the paper from the rubbing end to the hand, against the clock.
 */
export const HELD = {
  way: { pitch: 0.92, yaw: -0.82 },
  work: { pitch: 0.58, yaw: -0.52 },
  rest: { pitch: 0, yaw: 0.3 },
}
/** The hand turns a little with each move. */
const SWING = { pitch: 0.07, yaw: 0.13 }
/** From the end of one row to the start of the next one, the hand lifts the rubber a little and brings it over in an arc. In millimeters and milliseconds. */
const HOP = { from: 1.5, lift: 1.4, more: 0.14, most: 9, least: 70, perMm: 2.6, longest: 260, pitch: 0.1 }
/** The rubber goes back and forth while it goes along a row. */
const SHAKE = { times: 5, wide: 3.2, high: 0.9 }
/** The part of a row that the rubbing end covers, in millimeters. */
const END_MM = 7

/** A place on the window, in CSS pixels. */
export interface RubberPlace {
  x: number
  y: number
}
/** The place is the one of the end that rubs. */
export interface RubberPose extends RubberPlace {
  /** The distance from the paper in millimeters of the book. */
  height: number
  pitch: number
  yaw: number
}

export const mix = (from: number, to: number, share: number) => from + (to - from) * share
export const ease = (share: number) => share * share * (3 - 2 * share)

/** The way of the rubber over the rows of a text. Between two rows, the hand lifts it and brings it over, so it is never at a new place in one frame. */
export class RubberRows {
  private readonly strokes: readonly Stroke[]
  private readonly unit: number
  private readonly rowMs: number
  /** When each row begins, and the time of the way to it, in milliseconds. */
  private readonly times: readonly { hop: number; start: number }[]

  /**
   * @param unit CSS pixels for one millimeter
   * @param rowMs the time for one row
   */
  constructor(strokes: readonly Stroke[], unit: number, rowMs: number) {
    this.rowMs = rowMs
    this.strokes = strokes
    this.unit = unit
    let end = 0
    this.times = strokes.map((stroke, index) => {
      const last = strokes[index - 1]
      const apart = last ? this.apart(this.edgeOf(last, 1), this.edgeOf(stroke, 0)) : 0
      const hop = apart < HOP.from ? 0 : Math.min(HOP.longest, HOP.least + apart * HOP.perMm)
      const start = end + hop
      end = start + this.rowMs
      return { hop, start }
    })
  }

  /** The time and the height of the way from a place on the paper to the first row. */
  wayFrom(from: RubberPlace, mostLift: number): { ms: number; lift: number } {
    const [first] = this.strokes
    const apart = first ? this.apart(from, this.edgeOf(first, 0)) : 0
    return { ms: Math.min(this.rowMs * 0.9, HOP.least + apart * HOP.perMm * 1.4), lift: Math.min(mostLift, HOP.lift + apart * 0.3) }
  }

  /**
   * The rubber after a time.
   *
   * @returns its pose, its row, and the part of this row that has no ink
   */
  at(time: number): { pose: RubberPose; row: number; along: number; isDone: boolean } | null {
    const row = Math.max(0, this.times.findLastIndex(({ start, hop }) => time >= start - hop))
    const [stroke, times] = [this.strokes[row], this.times[row]]
    if (!stroke || !times) return null
    const { width, isBack } = stroke
    if (time < times.start) return { pose: this.hop(this.strokes[row - 1] ?? stroke, stroke, 1 - (times.start - time) / times.hop), row, along: 0, isDone: false }
    const share = Math.min(1, (time - times.start) / this.rowMs)
    const wave = Math.sin(share * SHAKE.times * 2 * Math.PI)
    // The end of the rubber goes back and forth, and the ink is gone up to the farthest place where it was.
    const wide = Math.min(SHAKE.wide * this.unit, width / 6)
    const along = share === 1 ? 1 : Math.min(1, Math.max(0, share + (wave * wide) / width))
    const y = stroke.top + stroke.height / 2 + Math.cos(share * SHAKE.times * 2 * Math.PI) * this.shakeOf(stroke)
    return {
      pose: { x: stroke.left + width * (isBack ? 1 - along : along), y, height: 0, pitch: HELD.work.pitch + SWING.pitch * wave, yaw: HELD.work.yaw - SWING.yaw * wave * (isBack ? -1 : 1) },
      row, along, isDone: share === 1 && row === this.strokes.length - 1,
    }
  }

  /** How far the rubber goes up and down on a row. */
  private shakeOf({ height }: Stroke): number {
    return Math.max(SHAKE.high, (height / this.unit - END_MM) / 2) * this.unit
  }

  /** The place of the rubber at the start or at the end of a row. @param along 0 or 1 */
  edgeOf(stroke: Stroke, along: 0 | 1): RubberPlace {
    return { x: stroke.left + stroke.width * (stroke.isBack ? 1 - along : along), y: stroke.top + stroke.height / 2 + this.shakeOf(stroke) }
  }

  /** In millimeters. */
  private apart(from: RubberPlace, to: RubberPlace): number {
    return Math.hypot(to.x - from.x, to.y - from.y) / this.unit
  }

  private hop(before: Stroke, next: Stroke, share: number): RubberPose {
    const [from, to, across] = [this.edgeOf(before, 1), this.edgeOf(next, 0), ease(share)]
    const arc = Math.sin(Math.PI * share)
    return {
      x: mix(from.x, to.x, across), y: mix(from.y, to.y, across),
      height: arc * Math.min(HOP.most, HOP.lift + this.apart(from, to) * HOP.more),
      pitch: HELD.work.pitch + HOP.pitch * arc, yaw: HELD.work.yaw,
    }
  }
}
