import type { BufferGeometry } from 'three'
import { LiveForm, type Patch } from '../objects/LiveForm.ts'

/** The feet of the folded card are this far apart, so it stands on the bookcase behind the front edge, also when it is high. */
const FOOT_MM = 17.6
const THICKNESS = 0.7
/** The radius of the fold, on its outer side. Thick paper can't make a sharp one. */
export const FOLD = 1.5
/** The points of the round fold. */
const ROUND = 11

/** The angle of each half to the vertical. */
export const leanOf = (height: number) => Math.asin((FOOT_MM / 2 - FOLD) / height)

/** One sheet that is folded over: up at the front, around, and down at the back. Its feet stand at y = 0, and its middle is the origin. */
export function buildTent(width: number, height: number): BufferGeometry {
  const lean = leanOf(height)
  /** The middle of the round fold. */
  const top = height * Math.cos(lean) - FOLD * Math.sin(lean)
  const last = ROUND + 1
  /** The way over the card. @param inside how far the line is below the outer side */
  const over = (row: number, inside: number) => {
    const radius = FOLD - inside
    const turn = lean + (Math.PI - 2 * lean) * (Math.min(ROUND - 1, Math.max(0, row - 1)) / (ROUND - 1))
    const [y, z] = [top + radius * Math.sin(turn), radius * Math.cos(turn)]
    if (row > 0 && row < last) return { y, z }
    // From the end of the fold, straight down to the foot.
    return { y: 0, z: z + Math.sign(z) * y * Math.tan(lean) }
  }
  const side = (inside: number, tint: number, out: number): Patch => ({
    columns: 2, rows: last + 1, out: [0, out, 0],
    at: (column, row, spot) => Object.assign(spot, { x: (column - 0.5) * width, ...over(row, inside), tint }),
  })
  const cut = (x: number): Patch => ({
    columns: last + 1, rows: 2, out: [x, 0, 0],
    at: (column, row, spot) => Object.assign(spot, { x: (x * width) / 2, ...over(column, row * THICKNESS), tint: 0.84 }),
  })
  return new LiveForm([side(0, 1, 1), side(THICKNESS, 0.72, -1), cut(-1), cut(1)]).geometry
}
