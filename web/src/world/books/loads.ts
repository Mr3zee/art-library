/** The part of a place that decides which books go together. */
export interface StandingBook {
  area: string
  board: number
  row: string
  x: number
  book: { thicknessMm: number }
}

/** The first books of a list come one by one, so the reader sees each of them. The other ones come in stacks. */
const SINGLES = 10
/** What two hands hold. */
const MAX_BOOKS = 8
const MAX_MM = 165
/** Two books that stand together have less space between them. */
const TOGETHER_MM = 6

/** @param before the number of the books of the list that left the drawer already */
export const isStacked = (before: number): boolean => before >= SINGLES

/**
 * Divides books into loads for two hands. The books of one load stand side by side on one board.
 *
 * @param places the places in the order in which the books go
 * @param limit the number of the wanted loads
 */
export function inLoads<Place extends StandingBook>(places: readonly Place[], limit = Infinity): Place[][] {
  const loads: Place[][] = []
  for (const place of places) {
    const load = loads.at(-1)
    const [first, last] = [load?.[0], load?.at(-1)]
    const fits =
      load !== undefined && first !== undefined && last !== undefined &&
      load.length < MAX_BOOKS &&
      last.area === place.area && last.board === place.board && last.row === place.row &&
      Math.abs(last.x + last.book.thicknessMm - place.x) < TOGETHER_MM &&
      place.x + place.book.thicknessMm - first.x <= MAX_MM
    if (fits) load.push(place)
    else if (loads.length >= limit) return loads
    else loads.push([place])
  }
  return loads
}
