import type { BookView, RatingView, ReadView, RibbonView } from 'art-library-client'
import { formats, writeDate } from '../../texts/texts.ts'

const STATUS_NAMES: Record<string, string> = {
  NOT_STARTED: 'Unread',
  IN_PROGRESS: 'Reading',
  FINISHED: 'Read',
  POSTPONED: 'Postponed',
  DROPPED: 'Dropped',
}

const FORMAT_NAMES: Record<string, string> = { PAPER: 'Paper', EBOOK: 'E-book', AUDIOBOOK: 'Audiobook' }

export function statusName(ribbon: RibbonView): string {
  return ribbon.name ?? STATUS_NAMES[ribbon.status ?? ''] ?? ''
}

export function formatName(format: string): string {
  return FORMAT_NAMES[format] ?? format
}

/** `2015-03-14` becomes `March 14, 2015` in the USA and `14 March 2015` in many other regions. */
export const dateText = writeDate

/** `8.75`, or `8,75` in a region with a decimal comma. */
export const ratingText = ({ quarters }: Pick<RatingView, 'quarters'>) => formats().number(quarters / 4)

export function describeBook(book: BookView): string {
  const read: ReadView | undefined = book.reads[0]
  return [
    book.authors.length > 0 ? `${book.title} by ${book.authors.join(', ')}` : book.title,
    book.ribbon && statusName(book.ribbon),
    read?.date && `last read ${dateText(read.date)}`,
    book.shelfRating && `rated ${ratingText(book.shelfRating)} of 10`,
  ]
    .filter(Boolean)
    .join(', ')
}

/** The names for a place that is too small for the full names. */
export function surnames(authors: string[]): string {
  return authors.map(surname).join(' · ')
}

const PARTICLES = new Set(['le', 'la', 'de', 'del', 'der', 'di', 'da', 'du', 'van', 'von', 'ten', 'ter', 'st.'])

/** `Ursula K. Le Guin` becomes `Le Guin`. */
function surname(name: string): string {
  const words = name.split(' ')
  let start = words.length - 1
  while (start > 1 && PARTICLES.has(words[start - 1]?.toLowerCase() ?? '')) start--
  return words.slice(start).join(' ')
}
