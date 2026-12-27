import { hash } from '../../design/noise.ts'
import type { Point } from './cutOut.ts'

const STEPS = 26

/** The edge of a torn paper from the top to the bottom, in parts of the width and the height. It is the same for the 3D paper and its words. */
export function tearLine(seed: number): Point[] {
  return Array.from({ length: STEPS + 1 }, (_, step) => {
    const slow = (hash(Math.floor(step / 5), seed, 3) - 0.5) * 0.05
    const fast = (hash(step, seed, 4) - 0.5) * 0.022
    return { x: 0.5 + 0.03 * Math.sin((step / STEPS) * 4 + seed) + slow + fast, y: step / STEPS }
  })
}

/** The outline of one half, clockwise on the window. */
export function halfOf(line: readonly Point[], side: 'left' | 'right'): Point[] {
  return side === 'left' ? [{ x: 0, y: 0 }, ...line, { x: 0, y: 1 }] : [{ x: 1, y: 1 }, ...[...line].reverse(), { x: 1, y: 0 }]
}

/** An outline for `clip-path`. */
export const polygonOf = (outline: readonly Point[]) => `polygon(${outline.map(({ x, y }) => `${(x * 100).toFixed(2)}% ${(y * 100).toFixed(2)}%`).join(', ')})`

/** Each paper tears in its own way, and its words take the same line. */
export function seedOf(id: string): number {
  let sum = 0
  for (let index = 0; index < id.length; index++) sum += id.charCodeAt(index)
  return sum % 97
}
