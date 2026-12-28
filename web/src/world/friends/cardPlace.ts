import type { ScreenPose } from '../papers/Papers.ts'
import type { Rect } from '../papers/rect.ts'
import { READING_Z } from '../depths.ts'
import { IN_CASE } from './caseSpace.ts'

const MARGIN = 12

/** Where a card of this size comes to the reader. It stays near its slits and inside the window. */
export function placeCard(slot: Rect, least: { width: number; height: number }): Rect {
  const { innerWidth, innerHeight } = window
  const width = Math.min(innerWidth - 2 * MARGIN, Math.max(least.width, slot.width))
  const height = Math.min(innerHeight - 2 * MARGIN, least.height)
  const clamp = (value: number, most: number) => Math.round(Math.max(MARGIN, Math.min(most - MARGIN, value)))
  return { width, height, left: clamp(slot.left + (slot.width - width) / 2, innerWidth - width), top: clamp(slot.top + slot.height / 2 - height * 0.4, innerHeight - height) }
}

export const middleOf = ({ left, top, width, height }: Rect) => ({ x: left + width / 2, y: top + height / 2 })

/** The pose of a card in its slits. A card in the hand is higher than its slits, so its lower part is still behind the page. Its depth in the slits is in front of the paper of the pocket. */
export const homeOf = (slot: Rect, width: number, height: number, z: number): ScreenPose => ({ ...middleOf(slot), scale: slot.width / width, angle: 0, z: Math.min(READING_Z + 12.5, z), peek: Math.min(1, slot.height / ((slot.width / width) * height)) })

/** The pose of a card in the middle of a flat case, at the depth `z` that it keeps on its way. One that is higher than the case comes out of its top, and any other one goes straight to its place. */
export function homeInCase(slot: Rect, width: number, height: number, z: number): ScreenPose {
  const scale = Math.min(1, (slot.width * IN_CASE) / width)
  const pose = { ...middleOf(slot), scale, angle: 0, z }
  const high = slot.height * IN_CASE
  return scale * height > high ? { ...pose, peek: high / (scale * height) } : pose
}
