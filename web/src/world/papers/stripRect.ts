import { tokens } from '../../design/design.ts'
import type { Rect } from './rect.ts'

export const STRIP = { width: tokens['size.slip-width'], height: tokens['size.slip-height'] * 1.25 }
const { width: WIDTH, height: HEIGHT } = STRIP

/**
 * The place of the strip: above the books, and always completely in the window.
 *
 * @param crate the crate with its raised book on the window
 */
export function stripRect(width: number, height: number, crate: Rect | null): Rect {
  const margin = tokens['size.near-margin']
  const middle = crate ? crate.left + crate.width / 2 : width - WIDTH / 2
  return {
    left: Math.max(margin, Math.min(width - WIDTH - margin, middle - WIDTH / 2)),
    top: Math.max(margin, Math.min(height - HEIGHT - margin, (crate?.top ?? height) - HEIGHT - 14)),
    width: WIDTH,
    height: HEIGHT,
  }
}
