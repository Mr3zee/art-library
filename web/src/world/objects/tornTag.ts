/** Where the large part of a torn tag is, from its place on the ring. X, Y, and Z are millimeters, and Y goes up. */
export interface TornPose {
  x: number
  y: number
  z: number
  /** Against the clock, in radians. */
  angle: number
  /** The part leans back or to the front, in radians. */
  tilt: number
  /** In millimeters. */
  bend: number
}

/** The hand tears from the left to the right in this time, in seconds. */
export const RIP_SECONDS = 0.34
/** First the part goes down in front of the tags behind it, and then it comes off the other tags to the reader. */
const PULL = { down: 30, front: 46, starts: 0.16, takes: 0.5 }
/** Air holds a paper: it reaches this speed after about this time, and then it swings from side to side. */
const AIR = { speed: 300, takes: 0.36, wide: 15, turn: 0.34, flutter: 0.22, bend: 5 }
const SWING = { speed: 5, start: 0.5, over: Math.PI * 1.06, turns: 1.05 }

const ease = (share: number) => {
  const held = Math.max(0, Math.min(1, share))
  return held * held * (3 - 2 * held)
}

/** @param seconds the time since the tear began @param side the first swing goes to this side, so two parts never fall in the same way */
export function tornPose(seconds: number, side: 1 | -1): TornPose {
  const ripped = ease(seconds / RIP_SECONDS)
  const pulled = Math.max(0, seconds - RIP_SECONDS)
  const falls = Math.max(0, pulled - PULL.starts)
  const swing = (shift: number) => Math.sin(SWING.speed * falls + SWING.start + shift) - Math.sin(SWING.start + shift)
  const loose = ease(falls / 0.5)
  return {
    x: side * AIR.wide * loose * swing(0),
    y: -2.5 * ripped - PULL.down * ease(pulled / 0.3) - AIR.speed * (falls - AIR.takes * (1 - Math.exp(-falls / AIR.takes))),
    z: PULL.front * ease(falls / PULL.takes),
    // The hand opens the tear at its left end first.
    angle: 0.07 * ripped + side * AIR.turn * loose * swing(0.6),
    // It turns over only when it is far enough from the wall.
    tilt: SWING.over * ease((falls - 0.2) / SWING.turns) + AIR.flutter * loose * Math.sin(SWING.speed * 1.7 * falls),
    bend: 0.02 + AIR.bend * loose * (0.8 + 0.2 * Math.sin(SWING.speed * falls * 1.3)),
  }
}
