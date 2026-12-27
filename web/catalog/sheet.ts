import type { Region } from './html.ts'
import type { Result } from './results.ts'

/** The width of a picture on a sheet. The pictures of the shoot have 1600 pixels or more, and the page keeps them. */
const TILE = 1600
const GAP = 16
/** A WebP has at most 16383 pixels in each direction. */
const HIGHEST = 16_000

export interface Layout {
  width: number
  height: number
  /** The place of each still picture, in the order of the result. */
  stills: Region[]
}

/** The places of all pictures of an element on its sheet: day at the left, and night at the right. */
export function layoutSheet(stills: Result['stills']): Layout {
  const rowOf = ({ state, view }: Result['stills'][number]) => `${state} ${view}`
  const heightOf = (still: Result['stills'][number]) => Math.round((still.height * TILE) / still.width)
  const tops = new Map<string, number>()
  let y = 0
  for (const row of new Set(stills.map(rowOf))) {
    tops.set(row, y)
    y += Math.max(...stills.filter((still) => rowOf(still) === row).map(heightOf)) + GAP
  }
  const places = stills.map((still) => ({ x: still.light === 'day' ? 0 : TILE + GAP, y: tops.get(rowOf(still)) ?? 0, width: TILE, height: heightOf(still) }))
  const width = Math.max(1, ...places.map((place) => place.x + place.width))
  // The browser makes no higher WebP, so a very long sheet gets smaller pictures.
  const share = Math.min(1, HIGHEST / y)
  const fit = (region: Region): Region => ({ x: Math.round(region.x * share), y: Math.round(region.y * share), width: Math.round(region.width * share), height: Math.round(region.height * share) })
  return { width: Math.round(width * share), height: Math.max(1, Math.round(y * share)), stills: places.map(fit) }
}
