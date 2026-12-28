import { hash } from '../../../design/noise.ts'
import { smooth } from '../../books/pose.ts'
import type { Patch } from '../../objects/LiveForm.ts'

/** The seal of an envelope in millimeters. The stamp presses its middle flat, and the wax goes up around it. */
export const SEAL = { radius: 11, pressed: 7.6, high: 1.9, low: 0.9 } as const

/** The profile from the middle to the edge: the part of the radius, and the height. The last one is the wax on the paper. */
const PROFILE = [
  [0, SEAL.low], [0.35, SEAL.low], [0.62, SEAL.low], [0.68, SEAL.low + 0.12], [0.72, SEAL.high - 0.35], [0.78, SEAL.high],
  [0.86, SEAL.high - 0.06], [0.93, SEAL.high - 0.5], [0.98, SEAL.high - 1.2], [1, 0],
] as const
/** Before the stamp, the wax is a round drop of this height. */
export const DROP = 3
/** The steps around one half. */
const STEPS = 40
/** The halves of a broken seal go apart by so many millimeters, and each one turns a little. */
const BROKEN = { apart: 2.4, turn: 0.07 }

/** The edge of the wax isn't a circle: it ran out more at some places. The part of the radius at an angle. */
export function edgeOf(seed: number, angle: number): number {
  const wave = (count: number, salt: number) => Math.sin(count * angle + 2 * Math.PI * hash(seed, salt, 5))
  return 1 + 0.035 * wave(2, 1) + 0.028 * wave(3, 2) + 0.016 * wave(5, 3)
}

/** The line where a seal breaks, in millimeters above its middle. Both halves have it, so a whole seal shows no line. */
export function crackAt(seed: number, x: number): number {
  const at = (x / SEAL.radius + 1) * 4
  const [from, share] = [Math.floor(at), at % 1]
  const step = (index: number) => (hash(index, seed, 9) - 0.5) * 2.6
  return step(from) + (step(from + 1) - step(from)) * share
}

/**
 * The two halves of a seal. The middle on the paper is the origin.
 *
 * @param now `crack` goes from 0 for a whole seal to 1 for a broken one, `size` from 0 for no wax to 1, and `pressed` from 0 for a round drop to 1 for
 *   wax with the face of the stamp. All of them can change.
 */
export function sealOf(seed: number, now: { crack: number; size: number; pressed: number }): Patch[] {
  return [1, -1].flatMap((side): Patch[] => {
    /** @param half from 0 at the right end of the crack to 1 at its left end */
    const place = (half: number, part: number, high: number, spot: Parameters<Patch['at']>[2]) => {
      const angle = side * half * Math.PI
      const wide = part * SEAL.radius * (1 + (edgeOf(seed, angle) - 1) * smooth(0.7, 1, part))
      const x = Math.cos(angle) * wide
      // Near the crack, the points follow its line. The shift depends only on the place, so no two points change their order.
      const above = Math.sin(angle) * wide
      const y = above + crackAt(seed, x) * (1 - smooth(0, SEAL.pressed, Math.abs(above))) * (1 - smooth(0.9, 1, part))
      const turn = side * BROKEN.turn * now.crack
      spot.x = (x * Math.cos(turn) - y * Math.sin(turn)) * now.size
      spot.y = (x * Math.sin(turn) + y * Math.cos(turn) + (side * BROKEN.apart * now.crack) / 2) * now.size
      const drop = DROP * Math.sqrt(1 - Math.min(1, part) ** 2)
      spot.z = (high === 0 ? 0 : drop + (high - drop) * now.pressed) * now.size
    }
    return [
      {
        columns: STEPS + 1, rows: PROFILE.length, out: [0, 0, 1],
        at: (column, row, spot) => {
          const [part, high] = PROFILE[row] ?? PROFILE[0]
          place(column / STEPS, part, high, spot)
          spot.tint = part < 0.68 ? 0.94 : 1
        },
      },
      // The broken face of the wax, from one end of the crack to the other one.
      {
        columns: 2 * PROFILE.length, rows: 2, out: [0, -side, 0],
        at: (column, row, spot) => {
          const isLeft = column < PROFILE.length
          const [part, high] = PROFILE[isLeft ? PROFILE.length - 1 - column : column - PROFILE.length] ?? PROFILE[0]
          place(isLeft ? 1 : 0, part, row === 0 ? high : 0, spot)
          spot.tint = 0.8
        },
      },
    ]
  })
}
