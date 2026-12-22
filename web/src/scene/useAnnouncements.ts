import type { BookcaseView } from 'art-library-client'
import { useState } from 'react'
import { findMoved } from './books.ts'
import { findSpot, placeSections, type Scene } from './rows.ts'

export interface Announcement {
  text: string
  /** A new number makes a screen reader read the same text again. */
  number: number
}

/** The text for a screen reader: where the held book is, and the result of each move. */
export function useAnnouncements(scene: Scene) {
  const { view } = scene
  const [last, setLast] = useState<Announcement>({ text: '', number: 0 })
  const [lastView, setLastView] = useState(view)
  /** The place where the user took the held book. */
  const [origin, setOrigin] = useState<string | null>(null)

  const announce = (text: string) => {
    setLast((before) => ({ text, number: before.number + 1 }))
  }

  if (lastView !== view) {
    setLastView(view)
    const before = { ...scene, view: lastView, sections: placeSections(lastView.shelves, scene.geometry.bays).sections }
    if (view.heldItemId !== lastView.heldItemId) {
      setOrigin(view.heldItemId ? placeOf(before, view.heldItemId) : null)
    }
    const text = describeChange(before, scene, origin)
    if (text) announce(text)
  }

  const held = view.heldItemId
  const heldText = view.isRefused
    ? 'You have read this book, so it stays in the library.'
    : held && view.hasTarget
      ? `${titleOf(scene, held)} over ${placeOf(scene, held) ?? ''}`
      : null
  const announcement: Announcement = heldText ? { text: heldText, number: -1 } : last
  return { announcement, announce }
}

function describeChange(before: Scene, after: Scene, origin: string | null): string | null {
  const { view } = after
  const failure = view.failure !== before.view.failure ? view.failure : null
  if (failure) return `${failure} Pull the lamp cord to try again.`

  if (view.notice && view.notice.text !== before.view.notice?.text) {
    if (view.notice.isFromCart) return `${view.notice.text} ${resultOf(after, before.view.heldItemId, origin)}`
    // A rejected move brings the book back.
    const [returned] = findMoved(before, after)
    return returned ? `${view.notice.text} ${resultOf(after, returned.book.itemId, null, true)}` : view.notice.text
  }
  if (before.view.heldItemId && !view.heldItemId) return resultOf(after, before.view.heldItemId, origin)
  return null
}

function resultOf(scene: Scene, itemId: string | null | undefined, origin: string | null, isReturned = false): string {
  const place = itemId ? placeOf(scene, itemId) : null
  if (!itemId || !place) return ''
  return `${titleOf(scene, itemId)} is ${isReturned || place === origin ? 'back ' : ''}on ${place}.`
}

function titleOf(scene: Scene, itemId: string): string {
  return findSpot(scene, itemId)?.placed.book.title ?? ''
}

function placeOf(scene: Scene, itemId: string): string | null {
  const spot = findSpot(scene, itemId)
  if (!spot) return null
  const { books } = spot.row
  return `${rowName(spot.row)}, position ${String(books.indexOf(spot.placed) + 1)} of ${String(books.length)}`
}

function rowName(row: BookcaseView['cart']): string {
  return row.name || 'the wishlist cart'
}
