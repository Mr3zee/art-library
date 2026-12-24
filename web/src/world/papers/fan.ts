import type { Rect } from './rect.ts'

/**
 * The ring with its threads above the first label, and the tag with the words below the last one, in CSS pixels. The free end of a loose label sags,
 * and the labels below it make space.
 */
export const FAN = { ring: 58, tag: 108, gap: 9, sag: 26, between: 12, row: 40, leastRow: 28, slit: 5 } as const

export interface FanPlan {
  rect: Rect
  /** The size of a label, and its place from the left upper corner of `rect`. */
  label: { width: number; height: number }
  cells: readonly { left: number; top: number }[]
  tag: Rect
}

/**
 * The place of the old labels in front of the reader: a column below the ring, or two when the window is low.
 *
 * @param middle the wanted middle on the window, near the ring
 */
export function planFan(count: number, screen: { width: number; height: number }, widest: number, margin: number, middle: number): FanPlan {
  const free = { width: screen.width - 2 * margin, height: screen.height - 2 * margin }
  const forRows = free.height - FAN.ring - FAN.sag - FAN.gap - FAN.tag
  const isLow = count > 1 && count * FAN.leastRow > forRows
  const columns = isLow ? 2 : 1
  const rows = Math.ceil(count / columns)
  const width = Math.min(widest, (free.width - (columns - 1) * FAN.between) / columns)
  const row = Math.max(FAN.leastRow, Math.min(FAN.row, forRows / Math.max(1, rows)))
  const whole = { width: columns * width + (columns - 1) * FAN.between, height: FAN.ring + rows * row + FAN.sag + FAN.gap + FAN.tag }
  const clamp = (value: number, size: number, all: number) => Math.max(margin, Math.min(all - size - margin, value))
  const tagWidth = Math.min(whole.width, widest)
  return {
    rect: { left: clamp(middle - whole.width / 2, whole.width, screen.width), top: clamp((screen.height - whole.height) / 2, whole.height, screen.height), ...whole },
    label: { width, height: row - FAN.slit },
    cells: Array.from({ length: count }, (_, index) => ({ left: Math.floor(index / rows) * (width + FAN.between), top: FAN.ring + (index % rows) * row })),
    tag: { left: (whole.width - tagWidth) / 2, top: whole.height - FAN.tag, width: tagWidth, height: FAN.tag },
  }
}
