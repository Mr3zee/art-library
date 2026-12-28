import type { KeptThingsView } from 'art-library-client'
import { say, t } from '../../texts/texts.ts'
import { noticeText } from './noticeText.ts'

/** The words on the card with the statuses. A book has ribbons, and a film has a strip of film. */
export interface StatusWords {
  title: () => string
  own: () => string
  name: () => string
  color: () => string
  saving: () => string
  used: (count: number) => string
  create: () => string
  change: (name: string) => string
  save: () => string
  keep: () => string
  cutOff: () => string
  putAway: () => string
  join: () => string
  joinSpoken: (name: string) => string
  joined: (name: string) => string
  cut: (name: string, count: number) => string
  cutItems: (count: number) => string
  lost: (name: string) => string
  thrown: (name: string) => string
  notice: (notice: KeptThingsView['notice']) => string | null
  /** A needle sews a cut ribbon on again. */
  hasNeedle: boolean
}

export const FILM_STATUS_WORDS: StatusWords = {
  title: () => t('film.statuses.title'),
  own: () => t('film.statuses.own.spoken'),
  name: () => t('film.statuses.name.spoken'),
  color: () => t('film.statuses.color'),
  saving: () => t('film.statuses.saving'),
  used: (count) => t('film.statuses.used', { count }),
  create: () => t('film.statuses.new'),
  change: (name) => t('film.statuses.change.spoken', { name }),
  save: () => t('film.statuses.save.spoken'),
  keep: () => t('film.statuses.keep.spoken'),
  cutOff: () => t('film.statuses.cut-off'),
  putAway: () => t('film.statuses.away.spoken'),
  join: () => t('film.statuses.cut.join'),
  joinSpoken: (name) => t('film.statuses.cut.join.spoken', { name }),
  joined: (name) => t('film.statuses.cut.join.done', { name }),
  cut: (name, count) => t('film.statuses.cut.spoken', { name, count }),
  cutItems: (count) => t('film.statuses.cut.films', { count }),
  lost: (name) => t('film.statuses.cut.lost', { name }),
  thrown: (name) => t('film.statuses.cut.throw.done', { name }),
  notice: (notice) => {
    if (!notice) return null
    if (notice.problem) return say(notice.problem.message)
    return notice.kind === 'NO_SPACE_FOR_RETURN' ? t('film.statuses.cut.no-space') : t('film.statuses.cut.changed')
  },
  hasNeedle: false,
}

export const BOOK_STATUS_WORDS: StatusWords = {
  title: () => t('ribbon.title'),
  own: () => t('ribbon.own.spoken'),
  name: () => t('ribbon.name.spoken'),
  color: () => t('ribbon.color'),
  saving: () => t('ribbon.saving'),
  used: (count) => t('ribbon.used', { count }),
  create: () => t('ribbon.new'),
  change: (name) => t('ribbon.change.spoken', { name }),
  save: () => t('ribbon.save.spoken'),
  keep: () => t('ribbon.keep.spoken'),
  cutOff: () => t('ribbon.cut-off'),
  putAway: () => t('ribbon.away.spoken'),
  join: () => t('ribbon.cut.sew'),
  joinSpoken: (name) => t('ribbon.cut.sew.spoken', { name }),
  joined: (name) => t('ribbon.cut.sew.done', { name }),
  cut: (name, count) => t('ribbon.cut.spoken', { name, count }),
  cutItems: (count) => t('ribbon.cut.books', { count }),
  lost: (name) => t('ribbon.cut.lost', { name }),
  thrown: (name) => t('ribbon.cut.throw.done', { name }),
  notice: (notice) => noticeText(notice, 'ribbon'),
  hasNeedle: true,
}
