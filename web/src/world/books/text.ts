import type { BookView, ReadView, RibbonView } from 'art-library-client'

const STATUS_NAMES: Record<string, string> = {
  UNREAD: 'Unread',
  READING: 'Reading',
  READ: 'Read',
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

/** `2015-03-14` becomes `14 March 2015`, and `2015-03` becomes `March 2015`. */
export function dateText(date: string, month: 'long' | 'short' = 'long'): string {
  const [year = '', monthNumber, day] = date.split('-')
  if (!monthNumber) return year
  const name = new Intl.DateTimeFormat('en', { month, timeZone: 'UTC' }).format(
    Date.UTC(2000, Number(monthNumber) - 1, 1),
  )
  return [day && String(Number(day)), name, year].filter(Boolean).join(' ')
}

export function describeBook(book: BookView): string {
  const read: ReadView | undefined = book.reads[0]
  return [
    book.authors.length > 0 ? `${book.title} by ${book.authors.join(', ')}` : book.title,
    book.ribbon && statusName(book.ribbon),
    read?.date && `last read ${dateText(read.date)}`,
    book.shelfRating && `rated ${book.shelfRating.text} of 10`,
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
