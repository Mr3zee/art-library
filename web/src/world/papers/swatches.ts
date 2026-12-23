import type { Rect } from './rect.ts'

/** One place of a grid on a card, in the unit of the card. */
export type Cell = Rect

/** More ribbons than this need two columns. */
const ONE_COLUMN = 11

/** The rows of the ribbon card. The first column is full before the second one starts. */
export function layOutStrips(count: number, area: Rect, highest: number): Cell[] {
  const columns = count > ONE_COLUMN ? 2 : 1
  const rows = Math.max(1, Math.ceil(count / columns))
  const height = Math.min(highest, area.height / rows)
  const width = area.width / columns
  return Array.from({ length: count }, (_, index) => ({
    left: area.left + Math.floor(index / rows) * width,
    top: area.top + (index % rows) * height,
    width,
    height,
  }))
}

/** The rolls of ribbon: a grid with places that are about square. */
export function layOutRolls(count: number, area: Rect, largest: number): Cell[] {
  let columns = Math.max(1, Math.ceil(Math.sqrt((count * area.width) / area.height)))
  while (Math.ceil(count / columns) * (area.width / columns) > area.height + 0.001) columns++
  const size = Math.min(largest, area.width / columns)
  const left = area.left + (area.width - size * columns) / 2
  return Array.from({ length: count }, (_, index) => ({ left: left + (index % columns) * size, top: area.top + Math.floor(index / columns) * size, width: size, height: size }))
}
