import type { BookView, OpenBookView, OpenBookViewModel, OpenItemView, OpenItemViewModel, RatingView } from 'art-library-client'
import { createContext, use } from 'react'
import { formatName, statusName } from '../books/text.ts'
import { copyNames } from '../films/copies.ts'
import { filmStatus } from '../films/filmText.ts'
import { formats, say, t } from '../../texts/texts.ts'
import type { CrossedLine } from './writing.ts'

/** The line that the user writes. */
export interface CardEntry {
  isOpinion: boolean
  /** The saved line that the user changes, or `null` for a new one. */
  lineId: string | null
  date: string
  understoodDate: string | null
  dateProblem: string | null
  rating: RatingView | null
  review: string
  reviewRemaining: number | null
  reviewProblem: string | null
  /** The place of a showing. It is `null` without a stamp, and `undefined` when the kind has no places. */
  venue?: string | null
  isSaving: boolean
}

/** The text on the open private note. */
export interface NoteDraft {
  text: string
  isSaving: boolean
  problem: string | null
  remaining: number | null
}

/** One status on the status card. */
export interface StatusOption {
  status: string | null
  statusId: string | null
  name: string
  color: string | null
  isSelected: boolean
  /** The number of items that have it. */
  count: number
}

export interface StatusDraft {
  statusId: string | null
  name: string
  color: string
  nameProblem: string | null
  colorProblem: string | null
  isSaving: boolean
}

/**
 * The state of the papers of an open item. The view models of the kinds differ in their names, and a book has texts where the other kinds have
 * messages of the catalog. The papers read only this form.
 */
export interface CardState {
  item: BookView
  /** The complete item, with the lines of its own card. It differs from `item` while the card of a season is open. */
  series: BookView
  /** The season of the card, or `null` for a card of the complete item. */
  season: number | null
  entry: CardEntry | null
  offersOpinion: boolean
  privateNotes: string | null
  crossedOutNotes: readonly CrossedLine[]
  /** The crossed-out line after the first press on "Rub it out". */
  rubbingId: string | null
  notesDraft: NoteDraft | null
  shelfOnlyReason: string | null
  statuses: readonly StatusOption[]
  statusLimitReason: string | null
  statusDraft: StatusDraft | null
  /** The last action failed. */
  hasProblem: boolean
}

/** What the papers do with an open item of each kind. */
export type CardModel = Pick<
  OpenBookViewModel,
  | 'writeEntry' | 'editEntry' | 'writeOpinion' | 'typeDate' | 'stampRating' | 'typeReview' | 'cancelEntry' | 'saveEntry'
  | 'crossOut' | 'crossOutOpinion' | 'crossOutNotes' | 'writeAgain' | 'rubOut' | 'leaveLine'
  | 'openNotes' | 'typeNotes' | 'cancelNotes' | 'saveNotes'
  | 'setStatus' | 'setCustomStatus' | 'writeStatus' | 'editStatus' | 'typeStatusName' | 'chooseStatusColor' | 'cancelStatus' | 'saveStatus'
> & {
  /** The user left the field of the date. */
  finishDate: () => void
  /** Removes an own status. The items that have it get `replacement`. */
  removeStatus: (statusId: string, replacement: string) => void
}

/** @returns `null` when no book is open */
export function cardOfBook(view: OpenBookView): CardState | null {
  const { book, entry, notesDraft, statusDraft } = view
  if (!book) return null
  return {
    item: book,
    series: book,
    season: null,
    entry: entry
      ? {
          isOpinion: entry.isOpinion,
          lineId: entry.readId ?? null,
          date: entry.date,
          understoodDate: entry.understoodDate ?? null,
          dateProblem: entry.dateProblem ?? null,
          rating: entry.rating ?? null,
          review: entry.review,
          reviewRemaining: entry.reviewRemaining ?? null,
          reviewProblem: entry.reviewProblem ?? null,
          isSaving: entry.isSaving,
        }
      : null,
    offersOpinion: view.offersOpinion,
    privateNotes: view.privateNotes ?? null,
    crossedOutNotes: view.crossedOutNotes,
    rubbingId: view.rubbingId ?? null,
    notesDraft: notesDraft ? { text: notesDraft.text, isSaving: notesDraft.isSaving, problem: notesDraft.problem ?? null, remaining: notesDraft.remaining ?? null } : null,
    shelfOnlyReason: view.shelfOnlyReason ?? null,
    statuses: view.statuses.map(({ status, statusId, name, color, isSelected, bookCount }) => ({
      status: status ?? null, statusId: statusId ?? null, name, color: color ?? null, isSelected, count: bookCount,
    })),
    statusLimitReason: view.statusLimitReason ?? null,
    statusDraft: statusDraft
      ? { ...draftOf(statusDraft), nameProblem: statusDraft.nameProblem ?? null, colorProblem: statusDraft.colorProblem ?? null }
      : null,
    hasProblem: !!view.problem,
  }
}

/** The state of an open film or series. @returns `null` when none is open */
export function cardOfItem(view: OpenItemView): CardState | null {
  const { item, card, statusDraft } = view
  if (!item || !card) return null
  const { entry, notesDraft } = card
  return {
    item: withLinesOf(item.book, card),
    series: item.book,
    season: card.season ?? null,
    entry: entry
      ? {
          isOpinion: entry.isOpinion,
          lineId: entry.lineId ?? null,
          date: entry.date,
          understoodDate: entry.understoodDate ?? null,
          dateProblem: textOf(entry.dateProblem),
          rating: entry.rating ?? null,
          review: entry.review,
          reviewRemaining: entry.reviewRemaining ?? null,
          reviewProblem: textOf(entry.reviewProblem),
          venue: entry.venue ?? null,
          isSaving: entry.isSaving,
        }
      : null,
    offersOpinion: card.offersOpinion,
    privateNotes: card.privateNotes ?? null,
    crossedOutNotes: card.crossedOutNotes.map(crossedLine),
    rubbingId: card.rubbingId ?? null,
    notesDraft: notesDraft ? { text: notesDraft.text, isSaving: notesDraft.isSaving, problem: textOf(notesDraft.problem), remaining: notesDraft.remaining ?? null } : null,
    shelfOnlyReason: textOf(item.shelfOnlyReason),
    statuses: view.statuses.map(({ status, statusId, name, ownName, color, isSelected, itemCount }) => ({
      status: status ?? null, statusId: statusId ?? null, name: ownName ?? textOf(name) ?? '', color: color ?? null, isSelected, count: itemCount,
    })),
    statusLimitReason: textOf(view.statusLimitReason),
    statusDraft: statusDraft
      ? { ...draftOf(statusDraft), nameProblem: textOf(statusDraft.nameProblem), colorProblem: textOf(statusDraft.colorProblem) }
      : null,
    hasProblem: !!view.problem,
  }
}

type ItemCard = NonNullable<OpenItemView['card']>

export const crossedLine = ({ id, kind, date, rating, text, venue, linesAbove, isSaving }: ItemCard['crossedOut'][number]): CrossedLine =>
  ({ id, kind, date, rating, text, venue, readsAbove: linesAbove, isSaving })

/** The face of a series has only the lines of the complete series. The papers of a season read the lines of its own card from the same place. */
export function withLinesOf(book: BookView, card: ItemCard): BookView {
  if (card.season === null || card.season === undefined) return book
  const own = { reads: card.lines, opinion: card.opinion, crossedOut: card.crossedOut.map(crossedLine) }
  return Object.create(book, Object.fromEntries(Object.entries(own).map(([name, value]) => [name, { value, enumerable: true }]))) as BookView
}

/** The view model of a film or a series with the names that the papers use. It is made once for each view model. */
export function modelOfItem(model: OpenItemViewModel<OpenItemView>): CardModel {
  return {
    writeEntry: (date) => { model.writeEntry(date) },
    editEntry: (lineId) => { model.editEntry(lineId) },
    writeOpinion: () => { model.writeOpinion() },
    typeDate: (text) => { model.typeDate(text) },
    finishDate: () => { model.finishField() },
    stampRating: (quarters) => { model.stampRating(quarters) },
    typeReview: (text) => { model.typeReview(text) },
    cancelEntry: () => { model.cancelEntry() },
    saveEntry: () => { model.saveEntry() },
    crossOut: (lineId) => { model.crossOut(lineId) },
    crossOutOpinion: () => { model.crossOutOpinion() },
    crossOutNotes: () => { model.crossOutNotes() },
    writeAgain: (lineId) => { model.writeAgain(lineId) },
    rubOut: (lineId) => { model.rubOut(lineId) },
    leaveLine: () => { model.leaveLine() },
    openNotes: () => { model.openNotes() },
    typeNotes: (text) => { model.typeNotes(text) },
    cancelNotes: () => { model.cancelNotes() },
    saveNotes: () => { model.saveNotes() },
    setStatus: (status) => { model.setStatus(status) },
    setCustomStatus: (statusId) => { model.setCustomStatus(statusId) },
    writeStatus: () => { model.writeStatus() },
    editStatus: (statusId) => { model.editStatus(statusId) },
    typeStatusName: (text) => { model.typeStatusName(text) },
    chooseStatusColor: (color) => { model.chooseStatusColor(color) },
    cancelStatus: () => { model.cancelStatus() },
    saveStatus: () => { model.saveStatus() },
    removeStatus: (statusId, replacement) => { model.removeStatus(statusId, replacement) },
  }
}

const textOf = (message: Parameters<typeof say>[0] | null | undefined): string | null => (message ? say(message) : null)

const draftOf = ({ statusId, name, color, isSaving }: { statusId?: string | null | undefined; name: string; color: string; isSaving: boolean }) =>
  ({ statusId: statusId ?? null, name, color, isSaving })

/** The words that differ between the cards of two kinds. A film has no "read", and a book has no "showing". */
export interface CardWords {
  /** The list of the lines, for a screen reader. */
  lines: () => string
  noLines: () => string
  /** The head of the column with the dates, and the name of its field. */
  date: () => string
  /** The start of the text for a screen reader about one line, for example "read of May 2024". */
  line: (date: string) => string
  undatedLine: () => string
  /** The word of the status, or an empty text. */
  statusOf: (item: BookView) => string
  /** What a screen reader says after a change. */
  news: {
    line: (date: string | null) => string
    opinion: () => string
    note: () => string
    status: (status: string) => string
    /** The side of the plate or the label for friends, and the format of a book or the copies of a film. `null` when they are the same. */
    other: (before: BookView, now: BookView) => string | null
  }
}

export const BOOK_WORDS: CardWords = {
  lines: () => t('book.card.lines.spoken'),
  noLines: () => t('book.card.empty.spoken'),
  date: () => t('book.card.date'),
  line: (date) => t('book.writing.read.spoken', { date }),
  undatedLine: () => t('book.writing.read.undated.spoken'),
  statusOf: ({ ribbon }) => (ribbon ? statusName(ribbon) : ''),
  news: {
    line: (date) => (date ? t('book.news.saved.spoken', { date }) : t('book.news.saved.undated.spoken')),
    opinion: () => t('book.news.opinion.spoken'),
    note: () => t('book.news.note.spoken'),
    status: (status) => (status ? t('book.news.status.spoken', { status }) : t('book.news.no-status.spoken')),
    other: (before, { format, isHidden }) => {
      if (before.isHidden !== isHidden) return t(isHidden ? 'bookplate.news.hidden.spoken' : 'bookplate.news.shown.spoken')
      if (before.format === format) return null
      return format ? t('book.news.format.spoken', { format: formatName(format) }) : t('book.news.no-format.spoken')
    },
  },
}

/** The words for other copies of a film or of a series. */
function copiesNews(before: BookView, { media }: BookView): string | null {
  if (before.media.join() === media.join()) return null
  return media.length > 0 ? t('film.news.copy.spoken', { copies: formats().list(copyNames(media)) }) : t('film.news.no-copy.spoken')
}

export const FILM_WORDS: CardWords = {
  lines: () => t('film.card.lines.spoken'),
  noLines: () => t('film.card.empty.spoken'),
  date: () => t('film.card.date'),
  line: (date) => t('film.writing.showing.spoken', { date }),
  undatedLine: () => t('film.writing.showing.undated.spoken'),
  statusOf: filmStatus,
  news: {
    line: (date) => (date ? t('film.news.saved.spoken', { date }) : t('film.news.saved.undated.spoken')),
    opinion: () => t('film.news.opinion.spoken'),
    note: () => t('film.news.note.spoken'),
    status: (status) => (status ? t('film.news.status.spoken', { status }) : t('film.news.no-status.spoken')),
    other: (before, now) => {
      if (before.isHidden !== now.isHidden) return t(now.isHidden ? 'film.label.news.hidden.spoken' : 'film.label.news.shown.spoken')
      return copiesNews(before, now)
    },
  },
}

/** The words of the open item. The papers of a book are the default. */
export const CardWordsContext = createContext(BOOK_WORDS)

export const useCardWords = () => use(CardWordsContext)

/** A series has showings as a film has, and its own words for what a change of the card did. */
export const SERIES_WORDS: CardWords = {
  ...FILM_WORDS,
  news: {
    ...FILM_WORDS.news,
    status: (status) => (status ? t('series.news.status.spoken', { status }) : t('series.news.no-status.spoken')),
    // Its card has no label for friends, so a change of the side has no words.
    other: copiesNews,
  },
}
