import type { BookView, CrossedOutLineView, RatingView } from 'art-library-client'
import { say, t } from '../../texts/texts.ts'
import { dateText } from '../books/text.ts'
import type { CardWords } from './cardKind.ts'
import type { AnyLine } from './lines.ts'

/** The text of one line of the card, or of a private note. */
export interface Writing extends AnyLine {
  kind: 'read' | 'opinion' | 'note'
  date: string | null
  /** Where the user saw the film, in words. */
  venue: string | null
  rating: RatingView | null
  text: string | null
}

/** The ID of the line "Not finished" among the IDs of the reads. A book has at most one. */
export const OPINION = 'opinion'

const writing = (id: string, kind: Writing['kind'], date: string | null, venue: string | null, rating: RatingView | null, text: string | null, isSaving: boolean, isCrossed = false): Writing => ({
  id, kind, date, venue, rating, text, isSaving, isCrossed, content: JSON.stringify([kind, date, venue, rating?.quarters ?? null, text]),
})

const KINDS: Record<string, Writing['kind']> = { READ: 'read', OPINION: 'opinion', NOTES: 'note' }

/** What the papers read from a crossed-out line. The lines of a season have it too. */
export type CrossedLine = Pick<CrossedOutLineView, 'id' | 'kind' | 'date' | 'venue' | 'rating' | 'text' | 'readsAbove' | 'isSaving'>

const crossedWriting = ({ id, kind, date, venue, rating, text, isSaving }: CrossedLine) =>
  writing(id, KINDS[kind] ?? 'read', date ?? null, say(venue), rating ?? null, text ?? null, isSaving, true)

/** The lines of the card from the top to the bottom. A crossed-out line stays at its place in the order (P-125). */
export function linesOfCard({ reads, opinion, crossedOut }: BookView, isSavingOpinion: boolean): Writing[] {
  const crossedReads = crossedOut.filter(({ kind }) => kind === 'READ')
  const lines: Writing[] = []
  for (let above = 0; above <= reads.length; above++) {
    lines.push(...crossedReads.filter(({ readsAbove }) => readsAbove === above).map(crossedWriting))
    const read = reads[above]
    if (read) lines.push(writing(read.id, 'read', read.date ?? null, say(read.venue), read.rating ?? null, read.review ?? null, read.isSaving))
  }
  if (opinion) lines.push(writing(OPINION, 'opinion', null, null, opinion.rating ?? null, opinion.review ?? null, isSavingOpinion))
  return [...lines, ...crossedOut.filter(({ kind }) => kind === 'OPINION').map(crossedWriting)]
}

/** So many crossed-out lines above the newest read stay in sight when the book opens. */
const MOST_ABOVE = 2

/** The newest read must be visible at the first look (P-097), so more crossed-out lines than [MOST_ABOVE] share one row. @returns their IDs */
export function foldedLines(lines: readonly Writing[]): ReadonlySet<string> {
  const newest = lines.findIndex(({ isCrossed }) => !isCrossed)
  return new Set(newest > MOST_ABOVE ? lines.slice(0, newest).map(({ id }) => id) : [])
}

/** The private note of now, which has its own place, and the crossed-out ones below it. */
export function linesOfNote(text: string | null, crossedOut: readonly CrossedLine[]): Writing[] {
  return [...(text ? [writing('note', 'note', null, null, null, text, false)] : []), ...crossedOut.map(crossedWriting)]
}

/** What a crossed-out line was, for a screen reader: "read of May 2024, rating 9. Better the second time." */
export function describeWriting({ kind, date, venue, rating, text }: Writing, words: CardWords): string {
  const line =
    kind === 'note' ? t('book.writing.note.spoken')
    : kind === 'opinion' ? t('book.writing.opinion.spoken')
    : date ? words.line(dateText(date))
    : words.undatedLine()
  const name = venue ? t('film.writing.venue.spoken', { writing: line, venue }) : line
  const writing = rating ? t('book.writing.rated.spoken', { writing: name, rating: rating.text }) : name
  const start = text && (text.length > 80 ? `${text.slice(0, 80).trimEnd()}…` : text)
  return start ? t('book.writing.text.spoken', { writing, text: start }) : t('book.writing.end.spoken', { writing })
}
