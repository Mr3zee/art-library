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
  /** The part of the words at the end of the row that the pen wrote until now, from 0 to 1. Without it, all of them are there. */
  written?: number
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
/** The time of the pen for the words at the end of a row, in seconds. */
const PEN = 0.45

/**
 * The strip on its way from one print to the next one: the punch makes one hole after the other. Then the pen writes the new words of the row.
 *
 * @param seconds the time since the press
 * @returns the print of now, and `isAtEnd` when it is `to`
 */
export function punchedPrint(from: StripPrint | null, to: StripPrint, seconds: number): { print: StripPrint; isAtEnd: boolean } {
  const steps = to.seasons.map((season, index) => {
    const before = from?.seasons[index]
    if (!before || before.number !== season.number) return null
    // Paper doesn't close its holes, and a dial has none.
    const holes = season.hasDial ? 0 : Math.max(0, season.seen - before.seen)
    const each = holes === 0 ? 0 : Math.min(PUNCH.each, PUNCH.all / holes)
    const seen = before.seen + Math.floor(seconds / (each || 1)) + 1
    if (holes > 0 && seen < season.seen) return { ...before, seen }
    const words = season.offer || season.date
    const written = (seconds - Math.max(0, holes - 1) * each) / PEN
    return words === '' || words === (before.offer || before.date) || written >= 1 ? null : { ...season, written: Math.max(0, written) }
  })
  if (steps.every((step) => !step)) return { print: to, isAtEnd: true }
  return { print: { ...to, seasons: to.seasons.map((season, index) => steps[index] ?? season) }, isAtEnd: false }
}
