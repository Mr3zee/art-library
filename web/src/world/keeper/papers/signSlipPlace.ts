import type { Rect } from '../../papers/rect.ts'

/** In CSS pixels. */
export const SIGN_SLIP = { width: 300, height: 168 } as const
const GAP = 16

/**
 * The place of the slip: at the right of the sign, so the reader sees both sides of the half-turned sign. In a narrow window, it is below the sign.
 *
 * @param sign the place of the sign on the window, or `null` without the 3D scene
 */
export function placeSignSlip(sign: Rect | null, screen: { width: number; height: number }): Rect {
  const { width, height } = SIGN_SLIP
  if (!sign) return { width, height, left: Math.round((screen.width - width) / 2), top: Math.round(screen.height * 0.2) }
  const beside = sign.left + sign.width + GAP
  const isBeside = beside + width + GAP <= screen.width
  const left = isBeside ? beside : (screen.width - width) / 2
  const top = isBeside ? sign.top + sign.height / 2 - height / 2 : sign.top + sign.height + GAP
  return { width, height, left: Math.round(left), top: Math.round(Math.max(GAP, Math.min(screen.height - height - GAP, top))) }
}
