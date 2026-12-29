import { smooth } from '../books/pose.ts'

/** The place of a sheet in the room, in millimeters. */
export interface SheetPose {
  /** The middle of the sheet. */
  x: number
  y: number
  z: number
  /** The upper edge is so far toward the reader, in radians. */
  tilt: number
}

interface Point {
  x: number
  y: number
  z: number
}

/** A sheet that stands behind things, below something that hangs low. */
export interface Drawn {
  height: number
  /** The middle of the sheet behind the things. */
  from: Point
  /** The middle of the sheet in front of the reader. */
  to: Point
  /** The highest of the things in front of the sheet, with some air. */
  over: number
  /** The lower front edge of the thing that hangs over the way, with some air. */
  under: { y: number; z: number }
  /** A board stands right behind the sheet, up to `over`. So the lower part can't swing back, and the sheet tilts only when all of it is above the board. */
  hasBack?: boolean
  /** The sheet tilts while these parts of its height come over the things, see `TILTS`. */
  tilts?: { from: number; to: number }
  /** The sheet goes to the right only in front of this depth. Before it, the reading wheel stands beside its way. */
  free: number
  /** The eye of the reader. */
  eye: Pick<Point, 'x' | 'z'>
}

/** The part of the way after which the sheet is clear of all things. */
const CLEAR = 0.6
/** The sheet tilts while these parts of its height come over the things. Its lower part swings back then, so only little of it is left behind them. */
const TILTS = { from: 0.5, to: 0.95 }
/** The sheet never lies flatter than this, so the reader still sees a sheet. */
const MOST_TILT = 1.35
/** The sheet stands upright after this part of the way from the things to the reader. */
const UPRIGHT = 0.7

/**
 * A hand draws a sheet out from behind things: it goes up, its upper edge comes toward the reader, and its lower edge follows. The sheet always goes
 * through one line above the things. Below the thing that hangs over the way, it only slides along its own plane, so it touches nothing there.
 *
 * @param value the part of the way, from 0 behind the things to 1 in front of the reader
 */
export function drawnOut({ height, from, to, over, under, free, eye, hasBack = false, tilts = TILTS }: Drawn, value: number): SheetPose {
  if (value >= 1) return { ...to, tilt: 0 }
  const most = Math.min(MOST_TILT, Math.atan2(under.z - from.z, Math.max(0.001, under.y - over)))
  /** The length of the sheet above the line: below 0, all of it is behind the things. */
  const first = from.y + height / 2 - over
  const last = height + (under.z - from.z) / Math.sin(most)
  const slide = (length: number): SheetPose => {
    const tilt = most * (hasBack ? smooth(height, last, length) : smooth(tilts.from * height, tilts.to * height, length))
    const middle = length - height / 2
    return { x: from.x, y: over + middle * Math.cos(tilt), z: from.z + middle * Math.sin(tilt), tilt }
  }
  if (value < CLEAR) {
    const part = Math.max(0, value) / CLEAR
    return slide(first + (last - first) * part * part * (2 - part))
  }
  const start = slide(last)
  const part = (value - CLEAR) / (1 - CLEAR)
  /** The sheet leaves the things with the speed that it has there, and it comes to rest in front of the reader. */
  const speed = ((last - first) / CLEAR) * (1 - CLEAR)
  const go = (a: number, b: number, along: number) => a + (b - a) * part * part * (3 - 2 * part) + along * speed * part * (1 - part) * (1 - part)
  const z = go(start.z, to.z, Math.sin(most))
  // On the window, the sheet goes straight to its place. In the room, a sheet that only comes nearer goes away from the middle of the window, and then back.
  const across = (point: Point) => (point.x - eye.x) / (eye.z - point.z)
  const [before, after] = [across(start), across(to)]
  const side = after > before ? smooth(free, to.z, z) : part * part * (3 - 2 * part)
  return { x: eye.x + (before + (after - before) * side) * (eye.z - z), y: go(start.y, to.y, Math.cos(most)), z, tilt: most * (1 - smooth(0, UPRIGHT, part)) }
}
