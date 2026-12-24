import { smooth } from '../books/pose.ts'

/** The paper leaves the wall in this part of its way. */
const OFF_THE_WALL = 0.35
/** Its depth in front of the furniture, in parts of the complete depth. */
const FRONT_SHARE = 0.8

/** The way from a place between the furniture: first straight to the reader, and then across the window. */
export function fromWall(value: number): { across: number; deep: number } {
  if (value <= OFF_THE_WALL) return { across: 0, deep: FRONT_SHARE * smooth(0, OFF_THE_WALL, value) }
  // The last swing of the paper goes on past its place.
  const across = value >= 1 ? value : smooth(OFF_THE_WALL, 1, value)
  return { across, deep: FRONT_SHARE + (1 - FRONT_SHARE) * across }
}
