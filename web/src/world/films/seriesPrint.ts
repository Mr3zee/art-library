import type { BookView, SeasonRowView } from 'art-library-client'
import { say, t } from '../../texts/texts.ts'
import { dateText } from '../books/text.ts'
import type { StripPrint, StripSeason } from './stripPunch.ts'
import type { CanPrint } from './seasonCans.ts'

/** A season with a year as its number has two digits of it on its sticker. */
const FIRST_YEAR = 1000

/** The number in the row of the strip. The specials have an "S" (MF15). */
export const rowLabel = (number: number) => (number === 0 ? t('series.specials.short') : String(number))

/** The number on the sticker of a can, which has space for two digits. */
export const canLabel = (number: number | null | undefined) =>
  number === null || number === undefined ? '' : number >= FIRST_YEAR ? `’${String(number % 100).padStart(2, '0')}` : rowLabel(number)

/** The words at the end of a row: the offer after the last punch, the season of now, or the date of the newest line. */
export function rowDate({ offersFinish, hasLine, state, latestDate }: SeasonRowView): string {
  if (offersFinish && !hasLine) return ''
  if (state === 'IN_PROGRESS') return t('series.now')
  if (latestDate) return dateText(latestDate, 'short')
  return hasLine ? t('card.undated') : ''
}

const stripSeason = (row: SeasonRowView): StripSeason => ({
  number: row.number,
  label: rowLabel(row.number),
  count: row.rings.count ?? null,
  seen: row.rings.seen,
  hasDial: row.rings.hasDial,
  counter: say(row.counter) ?? '',
  date: rowDate(row),
  offer: row.offersFinish && !row.hasLine ? t('series.finished-today') : '',
  hasReview: row.hasReview,
  rating: row.rating ?? null,
})

/** The years of a series, for example "2009 – 2014". */
export function yearsOf(series: BookView, years: readonly (number | null | undefined)[]): string {
  const known = [series.year, ...years].filter((year): year is number => typeof year === 'number')
  if (known.length === 0) return ''
  const [first, last] = [Math.min(...known), Math.max(...known)]
  return first === last ? String(first) : t('series.years', { from: String(first), to: String(last) })
}

/** All texts of the strip. @param current the index of the season whose can is out */
export function printStrip(series: BookView, seasons: readonly SeasonRowView[], current: number): StripPrint {
  const count = seasons.filter(({ number }) => number !== 0).length
  const years = yearsOf(series, seasons.map(({ year }) => year))
  return {
    title: series.title,
    subtitle: [count > 0 ? t('series.seasons', { count }) : '', years].filter(Boolean).join(' · '),
    hasReview: series.reads.some(({ review }) => review) || !!series.opinion?.review,
    seasons: seasons.map(stripSeason),
    current,
  }
}

/** A series without a season has one can without a number. */
export const printCans = (seasons: readonly SeasonRowView[]): CanPrint[] =>
  seasons.length === 0 ? [{ label: '', state: 'NOT_STARTED', rating: null }] : seasons.map(({ number, state, rating }) => ({ label: canLabel(number), state, rating: rating ?? null }))

/** The season whose can comes out first: the one of now, or the next one. */
export function firstOut(seasons: readonly { number?: number | null | undefined; state: string }[]): number {
  const find = (state: string) => seasons.findIndex((season) => season.number !== 0 && season.state === state)
  const now = find('IN_PROGRESS')
  if (now >= 0) return now
  const next = find('NOT_STARTED')
  return next >= 0 ? next : Math.max(0, seasons.findLastIndex(({ number }) => number !== 0))
}
