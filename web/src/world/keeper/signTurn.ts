/** Who can make an account. The sides of the sign have this order, and the next one is at the right. */
export const MODES = ['OPEN', 'INVITE', 'CLOSED'] as const
export type Mode = (typeof MODES)[number]
export type Half = 'left' | 'right'

/** The sign counts its turn in sixths of a circle: a side is in front at each second one, and an edge is in front between them. */
const AROUND = 2 * MODES.length
export const SIXTH = (2 * Math.PI) / AROUND

/** The mode on the side that a half of the sign turns to the front. */
export function modeAt(half: Half, front: Mode): Mode {
  const step = half === 'right' ? 1 : MODES.length - 1
  return MODES[(MODES.indexOf(front) + step) % MODES.length] ?? front
}

/**
 * Where the sign turns to, in sixths of a circle. It takes the shorter way.
 *
 * @param from where it is now
 * @param offered the mode of the first motion: the sign stops halfway, with the edge between both sides in front
 */
export function goalOf(from: number, mode: Mode, offered: Mode | null): number {
  const side = 2 * MODES.indexOf(mode)
  const front = side + AROUND * Math.round((from - side) / AROUND)
  if (offered === null || offered === mode) return front
  return front + (modeAt('right', mode) === offered ? 1 : -1)
}
