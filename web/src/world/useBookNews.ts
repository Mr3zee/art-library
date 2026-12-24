import type { OpenBookView } from 'art-library-client'
import { useEffect, useRef } from 'react'
import { useLatest } from '../useLatest.ts'
import { dateText, formatName, statusName } from './books/text.ts'

/** Tells a user with a screen reader what changed in the open book. A removal and a problem have their own texts. */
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

function newsOf(before: OpenBookView, { book, entry, notesDraft, privateNotes, problem }: OpenBookView): string | null {
  const old = before.book
  if (!book || old?.itemId !== book.itemId || problem) return null
  if (before.entry?.isSaving && !entry) {
    if (before.entry.isOpinion) return book.opinion ? 'The line “Not finished” is on the card.' : null
    const { readId, understoodDate } = before.entry
    const read = book.reads.find(({ id }) => id === readId) ?? book.reads.find(({ id }) => !old.reads.some((each) => each.id === id && !each.isSaving))
    const date = read?.date ? dateText(read.date) : read ? null : understoodDate
    return `The line ${date ? `of ${date}` : 'without a date'} is on the card.`
  }
  if (before.notesDraft?.isSaving && !notesDraft && privateNotes) return 'The private note is in the pocket of the card. Only you see it.'
  const [status, format] = [book.ribbon && statusName(book.ribbon), book.format]
  if (status !== (old.ribbon && statusName(old.ribbon))) return status ? `The ribbon is ${status} now.` : 'The book has no ribbon now.'
  if (format !== old.format) return format ? `The stamp says ${formatName(format)}.` : 'The stamp of the format is gone.'
  return null
}
