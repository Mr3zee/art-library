import type { BookcaseView, MessageView, PlacedBookView } from 'art-library-client'
import { useState } from 'react'
import { say, t } from '../texts/texts.ts'
import { placedPosition } from './books/positions.ts'
import { findBook, findMoved, itemsOf, rowName } from './library.ts'

export interface Announcement {
  text: string
  /** A new number makes a screen reader read the same text again. */
  number: number
}

/** The text for a screen reader: where the held book is, and the result of each action. */
export function useAnnouncements(view: BookcaseView, library: string) {
  // The library can fail before the first render.
  const [last, setLast] = useState<Announcement>({ text: view.failure ? describeFailure(view.failure) : '', number: 0 })
  const [lastView, setLastView] = useState(view)
  const [lastLibrary, setLastLibrary] = useState(library)
  /** The place where the user took the held book. */
  const [origin, setOrigin] = useState<string | null>(null)
  /** Why the hand gives the book back. It is more important than the place of the book. */
  const [reason, setReason] = useState<string | null>(null)
  /** The place of the held book at the last announcement. */
  const [placeBefore, setPlaceBefore] = useState<string | null>(null)

  const held = view.heldItemId
  const heldText = view.isRefused
    ? 'This book has a line on its card, so it stays in the library.'
    : held && view.hasTarget
      ? t('room.book.over.spoken', { title: titleOf(view, held), place: placeOf(view, held) ?? '' })
      : null

  const announce = (text: string) => {
    setLast((before) => ({ text, number: before.number + 1 }))
    setPlaceBefore(heldText)
  }

  if (lastView !== view) {
    setLastView(view)
    if (view.heldItemId !== lastView.heldItemId) setOrigin(view.heldItemId ? placeOf(lastView, view.heldItemId) : null)
    const isReturn = lastView.heldItemId && !view.heldItemId
    // Another library isn't a change of this one.
    const change = lastLibrary === library ? describeChange(lastView, view, origin) : null
    const text = isReturn && reason !== null ? reason : change
    if (isReturn) setReason(null)
    if (lastLibrary !== library) setLastLibrary(library)
    if (text) announce(text)
  }

  // An announcement about something else, for example a sign, stays until the book has another place.
  const announcement: Announcement = heldText && heldText !== placeBefore ? { text: heldText, number: -1 } : last
  return { announcement, announce, explainReturn: setReason }
}

const describeFailure = (failure: MessageView) => `${say(failure)} Pull the lamp cord to try again.`

function describeChange(before: BookcaseView, view: BookcaseView, origin: string | null): string | null {
  if (view.failure && say(view.failure) !== say(before.failure)) return describeFailure(view.failure)
  const news = say(view.notice?.message)
  if (view.notice && news !== null && news !== say(before.notice?.message)) {
    if (view.notice.isFromCart) return `${news} ${resultOf(view, before.heldItemId, origin)}`
    // A rejected move brings the book back.
    const returned = findMoved(before, view)
    const text = [say(view.failure), news].filter(Boolean).join(' ')
    return returned ? `${text} ${resultOf(view, returned, null, true)}` : text
  }
  const tidyUp = view.lastTidyUp
  if (tidyUp?.isSaved && !(before.lastTidyUp?.isSaved && before.lastTidyUp.number === tidyUp.number)) {
    const shelf = view.shelves.find((row) => row.id === tidyUp.shelfId)?.name ?? ''
    return tidyUp.isByHand ? t('duster.as-it-was.done', { shelf }) : `${shelf} is tidy.`
  }
  if (before.heldItemId && !view.heldItemId) return resultOf(view, before.heldItemId, origin)
  return null
}

function resultOf(view: BookcaseView, itemId: string | null | undefined, origin: string | null, isReturned = false): string {
  const place = itemId ? placeOf(view, itemId) : null
  if (!itemId || !place) return ''
  const title = titleOf(view, itemId)
  if (isReturned || place === origin) return t('room.book.back.spoken', { title, place })
  // The way back is the opposite move, so the user has to know the old place.
  return origin === null ? t('room.book.placed.spoken', { title, place }) : t('room.book.moved.spoken', { title, place, origin })
}

function titleOf(view: BookcaseView, itemId: string): string {
  return findBook(view, itemId)?.placed.book.title ?? ''
}

function placeOf(view: BookcaseView, itemId: string): string | null {
  const found = findBook(view, itemId)
  if (!found) return null
  return t('room.place.spoken', { row: rowName(found.row), position: found.index + 1, count: itemsOf(found.row).length })
}

/** What a screen reader says after an item got its next position. */
export function turnedText(title: string, placed: PlacedBookView): string {
  const position = placedPosition(placed)
  return t('room.turn.spoken', { title, position: position === 'face-out' ? 'other' : position })
}
