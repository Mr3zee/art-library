import type { Rect } from '../../papers/rect.ts'
import { LIBRARY_CARD } from '../libraryCardForm.ts'

/** CSS pixels for one millimeter of the card, in a window with enough space. */
const UNIT = 4.8
/** The free space around the card, in CSS pixels. */
const EDGE = 14

/** The place of the card of the library in the hand: in the middle of the window, a little above it. */
export function placeLibraryCard(screen: { width: number; height: number }): { rect: Rect; unit: number } {
  const unit = Math.min(UNIT, (screen.width - 2 * EDGE) / LIBRARY_CARD.width, (screen.height - 2 * EDGE) / LIBRARY_CARD.height)
  const [width, height] = [LIBRARY_CARD.width * unit, LIBRARY_CARD.height * unit]
  return { unit, rect: { width, height, left: Math.round((screen.width - width) / 2), top: Math.round((screen.height - height) * 0.42) } }
}
