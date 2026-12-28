import { tokens } from '../../design/design.ts'
import { LANES_END_MM } from '../books/shuffle.ts'
import { LENS } from '../CameraRig.ts'
import type { Framing } from '../framing.ts'
import type { ScreenPose } from './Papers.ts'
import type { Rect } from './rect.ts'

/** In front of the open book with its papers, and of the last lane where a book moves. */
export const SLIP_Z = LANES_END_MM + 30

/**
 * A paper that the librarian puts in front of the reader comes from below the window, in its real size. It lies a little askew in the hand,
 * and it gets straight when the hand lays it down.
 */
export const fromHand = (rect: Rect, depth = () => SLIP_Z) => (): ScreenPose => ({ x: rect.left + rect.width * 0.7, y: window.innerHeight + rect.height, scale: 1, angle: 0.16, z: depth() })

export interface SlipPlace {
  /** The right edge of the open book, or `null`. */
  bookRight: number | null
  /** The crate with its tag. */
  crate: Rect | null
  /** The camera can move to the side, so the crate has no fixed place on the window. */
  canPan: boolean
}

/**
 * The slip lies in the lower right corner: beside or below the open book, and otherwise beside the crate, because the
 * user can still take the book out of it.
 */
export function slipRect(width: number, height: number, { bookRight, crate, canPan }: SlipPlace): Rect {
  const margin = tokens['size.near-margin']
  const most = Math.min(tokens['size.slip-width'], width - 2 * margin)
  const left = bookRight ?? (crate && !canPan ? crate.left + crate.width : null)
  // In a tight space, the slip is in the middle between the object and the edge of the window.
  const space = left === null ? 0 : width - left
  const beside = space - margin
  const isBeside = beside >= tokens['size.slip-least']
  // A narrow slip needs one more line.
  const size = isBeside ? Math.min(most, beside) : most
  const tall = tokens['size.slip-height'] * (size < tokens['size.slip-width'] * 0.9 ? 1.2 : 1)
  const gap = Math.min(margin, (space - size) / 2)
  if (bookRight !== null || !crate) return { left: width - size - (isBeside ? gap : margin), top: height - tall - margin, width: size, height: tall }
  if (isBeside) return { left: crate.left + crate.width + gap, top: height - tall - margin, width: size, height: tall }
  return { left: width - size - margin, top: Math.max(margin, crate.top - tall - margin), width: size, height: tall }
}

/**
 * A box of the room on the window, in CSS pixels.
 *
 * @param z the depth of its front
 * @param stop the place of the camera
 */
export function placeOnWindow({ width, height, scale, y, stops }: Framing, box: { left: number; right: number; bottom: number; top: number }, z: number, stop = stops[0] ?? 0): Rect {
  const distance = height / scale / 2 / LENS
  const nearer = (scale * distance) / (distance - z)
  return { left: width / 2 + (box.left - stop) * nearer, top: height / 2 - (box.top - y) * nearer, width: (box.right - box.left) * nearer, height: (box.top - box.bottom) * nearer }
}
