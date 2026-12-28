import type { Region } from './html.ts'
import type { Result } from './results.ts'

/** The width of a picture on a sheet. The pictures of the shoot have 1600 pixels or more, and the page keeps them. */
const TILE = 1600
const GAP = 16
/** The compression works in squares of this size. A picture that starts in the middle of one makes the file larger. */
const BLOCK = 16
/** A WebP has at most 16383 pixels in each direction. */
const HIGHEST = 16_000

export interface Layout {
  width: number
  height: number
  /** The place of each still picture, in the order of the result. */
  stills: Region[]
}

/** Two or more small sheets go into one file up to this height. A larger one takes much memory of a phone. */
const HIGHEST_JOINED = 8000

/**
 * The page has a limited number of files, so small elements beside each other on the page have one file for their sheets. This costs no quality, because the
 * pictures are compressed only then.
 *
 * @returns the elements of each file, with the height where the sheet of each one starts
 */
export function joinSheets<T extends { width: number; height: number }>(sheets: readonly T[]): { width: number; height: number; parts: { sheet: T; top: number }[] }[] {
  const files: { width: number; height: number; parts: { sheet: T; top: number }[] }[] = []
  for (const sheet of sheets) {
    const last = files.at(-1)
    const top = last ? last.height + GAP : 0
    if (last && top + sheet.height <= HIGHEST_JOINED) {
      last.parts.push({ sheet, top })
      Object.assign(last, { width: Math.max(last.width, sheet.width), height: top + sheet.height })
    } else files.push({ width: sheet.width, height: sheet.height, parts: [{ sheet, top: 0 }] })
  }
  return files
}

/** The places of all pictures of an element on its sheet: day at the left, and night at the right. */
export function layoutSheet(stills: Result['stills']): Layout {
  const rowOf = ({ state, view }: Result['stills'][number]) => `${state} ${view}`
  const heightOf = (still: Result['stills'][number]) => Math.round((still.height * TILE) / still.width)
  const tops = new Map<string, number>()
  let y = 0
  for (const row of new Set(stills.map(rowOf))) {
    tops.set(row, y)
    y += Math.ceil((Math.max(...stills.filter((still) => rowOf(still) === row).map(heightOf)) + GAP) / BLOCK) * BLOCK
  }
  const places = stills.map((still) => ({ x: still.light === 'day' ? 0 : TILE + GAP, y: tops.get(rowOf(still)) ?? 0, width: TILE, height: heightOf(still) }))
  const width = Math.max(1, ...places.map((place) => place.x + place.width))
  // The browser makes no higher WebP, so a very long sheet gets smaller pictures.
  const share = Math.min(1, HIGHEST / y)
  const fit = (region: Region): Region => ({ x: Math.round(region.x * share), y: Math.round(region.y * share), width: Math.round(region.width * share), height: Math.round(region.height * share) })
  return { width: Math.round(width * share), height: Math.max(1, Math.round(y * share)), stills: places.map(fit) }
}
