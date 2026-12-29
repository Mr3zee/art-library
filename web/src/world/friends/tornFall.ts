import { smooth } from '../books/pose.ts'
import { LET_GO, RIP_TO } from '../papers/tearing.ts'

/** The hands tear the sheet from its upper edge to the lower one, in seconds, and hold the halves so far apart. The angle is in radians. */
const RIP = { seconds: 0.3, apart: 3.5, angle: 0.055 }
/** Then the halves fall. Air holds a paper: it reaches this speed after about this time, and it swings. In units and seconds. */
const AIR = { speed: 620, takes: 0.42, angle: 0.2, drift: 22 }
/** Each half swings in its own time, so the two never fall in the same way. */
const SWING = { left: { speed: 4.4, start: 0.2 }, right: { speed: 5.3, start: 0.65 } }

/** The hands turn the halves of a ripped paper away from each other, and hold them so far apart. The left one turns more to the reader. In units and radians. */
const APART = { gap: 10, angle: 0.05, turn: { left: 0.6, right: 0.24 } }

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
  return inAir(side, smooth(0, RIP.seconds, seconds), Math.max(0, seconds - RIP.seconds), height, RIP)
}

/**
 * The place of a half after the hands ripped the paper, see `tearing.ts`. Its form has the opening of the tear already. Until the tear is through, it stays.
 *
 * @returns `turn` is the angle around the upright line in the middle of the paper: the outer edge comes to the reader
 */
export function partOf(side: 'left' | 'right', seconds: number, height: number): HalfPlace & { turn: number } {
  const parted = smooth(RIP_TO, LET_GO, seconds)
  return { ...inAir(side, parted, Math.max(0, seconds - LET_GO), height, { apart: APART.gap, angle: APART.angle }), turn: APART.turn[side] * smooth(RIP_TO, LET_GO + 0.3, seconds) }
}

/** @param held from 0 to 1 while the hands bring the halves apart @param falls the seconds in the air */
function inAir(side: 'left' | 'right', held: number, falls: number, height: number, by: { apart: number; angle: number }): HalfPlace {
  const sign = side === 'left' ? -1 : 1
  const { speed, start } = SWING[side]
  const swing = smooth(0, 0.5, falls) * AIR.angle * (Math.sin(speed * falls + start) - Math.sin(start) * 0.4)
  const angle = sign * by.angle * held + swing
  return {
    x: sign * ((height / 2) * Math.abs(Math.sin(angle)) + by.apart * held + AIR.drift * smooth(0, 0.9, falls)),
    y: AIR.speed * (falls - AIR.takes * (1 - Math.exp(-falls / AIR.takes))),
    angle,
  }
}
