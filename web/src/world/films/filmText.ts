import type { BookView } from 'art-library-client'
import { statusName } from '../books/text.ts'
import { t } from '../../texts/texts.ts'

/** A film has its own words for the statuses that say "read" on a book (P-178). */
const FILM_STATUSES: Partial<Record<string, () => string>> = {
  NOT_STARTED: () => t('film.status.not-started'),
  IN_PROGRESS: () => t('film.status.in-progress'),
  FINISHED: () => t('film.status.finished'),
  WAITING: () => t('series.status.waiting'),
}

/** The word of the status, or an empty text for a film without one. */
export function filmStatus({ ribbon }: Pick<BookView, 'ribbon'>): string {
  if (!ribbon) return ''
  return ribbon.name ?? FILM_STATUSES[ribbon.status ?? '']?.() ?? statusName(ribbon)
}
