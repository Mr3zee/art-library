import type { Rect } from '../../papers/rect.ts'
import { CABINET, HOOKS } from './cabinetPlan.ts'
import { onCabinet } from './cabinetAreas.ts'

const GAP = 16
/** In CSS pixels. The slip of a refused key has more words. */
const SLIP = { width: 330, height: 218, refused: 318 } as const
const DOCUMENT = { width: 560, height: 420 } as const

/** The slip is at the right of the hooks, over the open door, so the reader sees the keys. In a narrow window, and over the paper on the cloth, it is at the lower edge. */
export function placeCabinetSlip(screen: { width: number; height: number }, { isCovered, isRefused }: { isCovered: boolean; isRefused: boolean }): Rect {
  const width = Math.min(SLIP.width, screen.width - 2 * GAP)
  const height = Math.min(isRefused ? SLIP.refused : SLIP.height, screen.height - 2 * GAP)
  const hooks = onCabinet({ left: HOOKS.IN_USE, right: CABINET.width / 2 + 4, low: 0, high: 0, z: 0 }, screen)
  const beside = hooks.left + hooks.width
  const isBeside = !isCovered && beside + width + GAP <= screen.width
  return {
    width, height,
    left: Math.round(isBeside ? beside : (screen.width - width) / 2),
    top: Math.round(isBeside ? (screen.height - height) / 2 : screen.height - height - GAP),
  }
}

/** The open document in the hand. A long one scrolls. */
export function placeDocument(screen: { width: number; height: number }): Rect {
  const [width, height] = [Math.min(DOCUMENT.width, screen.width - 2 * GAP), Math.min(DOCUMENT.height, screen.height - 2 * GAP)]
  return { width, height, left: Math.round((screen.width - width) / 2), top: Math.round((screen.height - height) / 2) }
}
