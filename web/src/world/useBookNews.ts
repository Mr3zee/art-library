import type { OpenBookView } from 'art-library-client'
import { useEffect, useRef } from 'react'
import { t } from '../texts/texts.ts'
import { useLatest } from '../useLatest.ts'
import { describeWriting, linesOfCard, linesOfNote, type Writing } from './papers/writing.ts'
import { dateText, formatName, statusName } from './books/text.ts'

/** Tells a user with a screen reader what changed in the open book. A problem has its own text. */
export function useBookNews(view: OpenBookView, announce: (text: string) => void) {
  const last = useRef(view)
  const latest = useLatest({ announce })
  useEffect(() => {
    const before = last.current
    last.current = view
    const text = newsOf(before, view)
    if (text) latest.announce(text)
  }, [view, latest])
}

/** What a screen reader says, or `null` when nothing changed for the reader. */
export function newsOf(before: OpenBookView, view: OpenBookView): string | null {
  const { book, entry, notesDraft, privateNotes, problem } = view
  const old = before.book
  if (view.rubbingId && view.rubbingId !== before.rubbingId) return t('book.crossed.news.first-press.spoken')
  if (!book || old?.itemId !== book.itemId || problem) return null
  if (before.entry?.isSaving && !entry) {
    if (before.entry.isOpinion) return book.opinion ? 'The line “Not finished” is on the card.' : null
    const { readId, understoodDate } = before.entry
    const read = book.reads.find(({ id }) => id === readId) ?? book.reads.find(({ id }) => !old.reads.some((each) => each.id === id && !each.isSaving))
    const date = read?.date ? dateText(read.date) : read ? null : understoodDate
    return `The line ${date ? `of ${date}` : 'without a date'} is on the card.`
  }
  if (before.notesDraft?.isSaving && !notesDraft && privateNotes) return 'The private note is in the pocket of the card. Only you see it.'
  const crossed = newsOfLines(before, view)
  if (crossed) return crossed
  const [status, format] = [book.ribbon && statusName(book.ribbon), book.format]
  if (status !== (old.ribbon && statusName(old.ribbon))) return status ? `The ribbon is ${status} now.` : 'The book has no ribbon now.'
  if (format !== old.format) return format ? `The stamp says ${formatName(format)}.` : 'The stamp of the format is gone.'
  if (book.isHidden !== old.isHidden) return t(book.isHidden ? 'bookplate.news.hidden.spoken' : 'bookplate.news.shown.spoken')
  return null
}

/** What happened to the crossed-out lines. The ID of a line changes when the user crosses it out, so the texts are compared. */
function newsOfLines(before: OpenBookView, now: OpenBookView): string | null {
  const [old, lines] = [linesOf(before), linesOf(now)]
  const fresh = lines.filter(({ isCrossed, content }) => isCrossed && count(lines, content, true) > count(old, content, true))[0]
  if (fresh) {
    return count(old, fresh.content, false) > count(lines, fresh.content, false)
      ? t('book.crossed.news.crossed.spoken', { line: describeWriting(fresh) })
      : t('book.crossed.news.other-device.spoken', { line: describeWriting(fresh) })
  }
  const gone = old.filter(({ isCrossed, content }) => isCrossed && count(lines, content, true) < count(old, content, true))[0]
  if (!gone) return null
  return count(lines, gone.content, false) > count(old, gone.content, false) ? t('book.crossed.news.again.spoken', { line: describeWriting(gone) }) : t('book.crossed.news.rubbed-out.spoken')
}

const linesOf = ({ book, privateNotes, crossedOutNotes }: OpenBookView): Writing[] => [...(book ? linesOfCard(book, false) : []), ...linesOfNote(privateNotes ?? null, crossedOutNotes)]
const count = (lines: readonly Writing[], content: string, isCrossed: boolean) => lines.filter((line) => line.isCrossed === isCrossed && line.content === content).length
