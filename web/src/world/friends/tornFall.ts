import { smooth } from '../books/pose.ts'

/** The hands tear the sheet from its upper edge to the lower one, in seconds, and hold the halves so far apart. The angle is in radians. */
const RIP = { seconds: 0.3, apart: 3.5, angle: 0.055 }
/** Then the halves fall. Air holds a paper: it reaches this speed after about this time, and it swings. In units and seconds. */
const AIR = { speed: 620, takes: 0.42, angle: 0.2, drift: 22 }
/** Each half swings in its own time, so the two never fall in the same way. */
const SWING = { left: { speed: 4.4, start: 0.2 }, right: { speed: 5.3, start: 0.65 } }

/** Where a half is, in units of the card. The angle is clockwise. */
export interface HalfPlace {
  x: number
  y: number
  angle: number
}

/**
 * The place of a half after the tear.
 *
 * @param height the height of the thing. The upper ends go apart, and a turn of a half never brings its lower end over the other one.
 */
export function fallOf(side: 'left' | 'right', seconds: number, height: number): HalfPlace {
  const sign = side === 'left' ? -1 : 1
  const ripped = smooth(0, RIP.seconds, seconds)
  const falls = Math.max(0, seconds - RIP.seconds)
  const { speed, start } = SWING[side]
  const swing = smooth(0, 0.5, falls) * AIR.angle * (Math.sin(speed * falls + start) - Math.sin(start) * 0.4)
  const angle = sign * RIP.angle * ripped + swing
  return {
    x: sign * ((height / 2) * Math.abs(Math.sin(angle)) + RIP.apart * ripped + AIR.drift * smooth(0, 0.9, falls)),
    y: AIR.speed * (falls - AIR.takes * (1 - Math.exp(-falls / AIR.takes))),
    angle,
  }
}
