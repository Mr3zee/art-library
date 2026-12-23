import type { Rect } from './rect.ts'

/** One place of a grid on a card, in the unit of the card. */
export type Cell = Rect

/** The rows of the ribbon card in one column. A long list scrolls by whole rows. */
export interface StripList {
  /** The visible part. */
  area: Rect
  row: number
  /** The number of the visible rows. */
  visible: number
  isLong: boolean
}

/**
 * @param row the wanted height of a row. Rows that almost fit get a little lower.
 * @param foot the space for the words under a list that scrolls
 */
export function layOutStrips(count: number, area: Rect, row: number, foot: number): StripList {
  if (count * row * SQUEEZE <= area.height) return { area: { ...area, height: Math.min(area.height, count * row) }, row: Math.min(row, area.height / Math.max(1, count)), visible: count, isLong: false }
  const height = area.height - foot
  const visible = Math.max(1, Math.round(height / row))
  return { area: { ...area, height }, row: height / visible, visible, isLong: true }
}

const SQUEEZE = 0.88

/** The part of a strip that is there while its row leaves the visible part, from 0 to 1. */
export function shareOfStrip({ area, row }: StripList, index: number, scroll: number): number {
  const top = index * row - scroll
  const inside = Math.min(top + row, area.height) - Math.max(top, 0)
  return Math.max(0, Math.min(1, (inside / row - 0.45) / 0.5))
}

/** The rolls of ribbon: a grid with places that are about square. */
export function layOutRolls(count: number, area: Rect, largest: number): Cell[] {
  let columns = Math.max(1, Math.ceil(Math.sqrt((count * area.width) / area.height)))
  while (Math.ceil(count / columns) * (area.width / columns) > area.height + 0.001) columns++
  const size = Math.min(largest, area.width / columns)
  const left = area.left + (area.width - size * columns) / 2
  return Array.from({ length: count }, (_, index) => ({ left: left + (index % columns) * size, top: area.top + Math.floor(index / columns) * size, width: size, height: size }))
}
