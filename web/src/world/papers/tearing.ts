import { smooth } from '../books/pose.ts'

/**
 * Two hands tear a paper. First they bend it. Then the tear starts at one edge and runs to the other one, and the pieces open around its end like scissors.
 * After that, the hands turn the pieces away from each other, and let them go. In seconds.
 */
const HANDS = { bend: 0.3, rip: 0.55, part: 0.24 } as const
/** The tear starts here, and here it is through. */
export const RIP_FROM = HANDS.bend
export const RIP_TO = HANDS.bend + HANDS.rip
/** The hands let the pieces go. */
export const LET_GO = RIP_TO + HANDS.part

/** The paper holds the tear for a moment at first, and then the tear gets faster. */
const HOLDS = 0.45

export interface Tear {
  /** How much the hands bend the paper, from 0 to 1. */
  bend: number
  /** From 1 while the hands hold the paper to 0 for free pieces, which spring back and are flat again. */
  held: number
  /** The end of the tear on its way through the paper, from 0 to 1. */
  tip: number
}

/** @param seconds the time since the hands took the paper */
export function tearAfter(seconds: number): Tear {
  const share = Math.max(0, Math.min(1, (seconds - RIP_FROM) / HANDS.rip))
  const held = 1 - smooth(RIP_TO, RIP_TO + 0.3, seconds)
  return { bend: smooth(0, HANDS.bend, seconds) * held, held, tip: HOLDS * share + (1 - HOLDS) * share ** 2 }
}

/** One piece of a paper, and what the hand does with it. */
export interface Piece {
  /** The way of the tear through the paper. */
  length: number
  /** The way from the tear to the far edge of the piece. */
  wide: number
  /** The piece turns around the end of the tear by this angle until the tear is through, in radians. */
  opens: number
  /** The hand bends the far edge so far to the reader. */
  bow: number
  /** The hand pulls the start of the tear so far to the reader. The other hand pulls less, so the torn edges leave each other. */
  pull: number
}

/** The part of a piece beside the tear that still holds at the other piece. */
const HELD_SHARE = 0.22

/**
 * Where a point of a piece is during the tear.
 *
 * @param away its way from the line of the tear, on the side of the piece @param along its way from the edge where the tear starts
 * @param out its way from the straight middle of the tear. The bow follows it, because an uneven line would give the paper folds
 * @returns the same two ways, and the way to the reader
 */
export function tornPoint({ length, wide, opens, bow, pull }: Piece, { bend, held, tip }: Tear, away: number, along: number, out = away): { away: number; along: number; near: number } {
  const end = tip * length
  const behind = end - along
  const angle = opens * tip
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
  // Before the end of the tear, the two pieces are still one paper.
  const share = behind >= 0 ? 1 : smooth(0, wide * HELD_SHARE, away)
  const far = out / wide
  return {
    away: away + share * (away * cos + behind * sin - away),
    along: along + share * (end + away * sin - behind * cos - along),
    near: bow * bend * far ** 2 + pull * held * Math.max(0, behind / length) ** 1.5,
  }
}
