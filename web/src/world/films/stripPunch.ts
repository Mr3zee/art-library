import type { RatingView } from 'art-library-client'

/** What the strip says about one season. All texts are ready to draw. */
export interface StripSeason {
  number: number
  /** The number, a year, or "S" for the specials. */
  label: string
  count: number | null
  seen: number
  hasDial: boolean
  counter: string
  date: string
  /** The offer after the last punch. It stands in the place of the date. */
  offer: string
  hasReview: boolean
  rating: RatingView | null
}

export interface StripPrint {
  title: string
  subtitle: string
  hasReview: boolean
  seasons: readonly StripSeason[]
  /** The index of the season whose can is out. */
  current: number
}

/** The time from one hole to the next one, and the longest time for all holes of one press, in seconds. */
const PUNCH = { each: 0.07, all: 0.9 } as const

/**
 * The strip on its way from one print to the next one: the punch makes one hole after the other. The words of the new print come with the last hole.
 *
 * @param seconds the time since the press
 * @returns the print of now, and `isAtEnd` when it is `to`
 */
export function punchedPrint(from: StripPrint | null, to: StripPrint, seconds: number): { print: StripPrint; isAtEnd: boolean } {
  const steps = to.seasons.map((season, index) => {
    const before = from?.seasons[index]
    // Paper doesn't close its holes, and a dial has none.
    if (!before || season.hasDial || before.number !== season.number || season.seen <= before.seen) return null
    const holes = season.seen - before.seen
    const seen = before.seen + Math.floor(seconds / Math.min(PUNCH.each, PUNCH.all / holes)) + 1
    return seen >= season.seen ? null : { ...before, seen }
  })
  if (steps.every((step) => !step)) return { print: to, isAtEnd: true }
  return { print: { ...to, seasons: to.seasons.map((season, index) => steps[index] ?? season) }, isAtEnd: false }
}
