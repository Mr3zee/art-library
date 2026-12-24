import type { BookView } from 'art-library-client'
import { useState } from 'react'
import type { Engine } from './Engine.ts'

/** A book that lies in the crate. */
export interface CratedBook {
  book: BookView
  /** What is lost with the book, for example "3 reads, a private note". `null` for a book without a card. */
  details: string | null
  /** The place that "Put it back" names, for example "Poetry" or "the cart". `null` when its shelf is gone. */
  origin: string | null
}

/** The crate gets its books and does its work through this interface. The room knows nothing else about them. */
export interface CrateFeed {
  /** From the oldest to the newest one. A book from the crate stays in the list while the hand has it, so its place stays free. */
  books: readonly CratedBook[]
  /** The hand let a book go over the crate, and it fits. It can also be a book that the hand took out of the crate. The view must not have it anymore. */
  put: (itemId: string) => void
  /** The hand takes a book out of the crate. The view has it as `heldItemId` then. */
  lift: (itemId: string) => void
  /** "Put it back": the book must be at its old place in the view, and not in `books`. */
  takeBack: (itemId: string) => void
  /** The last step. The books fall when they aren't in `books` anymore. @returns `false` when nothing was deleted: the floor closes again */
  empty: (itemIds: readonly string[]) => Promise<boolean>
}

/** The floor is open a little under these books, or they fall. */
export interface CrateGap {
  itemIds: readonly string[]
  /** All books of the crate, and not only one. */
  isAll: boolean
  /** The second pull waits for its answer. */
  isFinal: boolean
}

export interface CrateControls {
  books: readonly CratedBook[]
  /** The book that stands higher and shows its strip. */
  raisedId: string | null
  gap: CrateGap | null
  open: (itemId: string) => void
  /** Closes the floor, or lets the raised book down. @returns `false` when there was nothing to close */
  close: () => boolean
  /** One pull at the ring. */
  pull: () => void
  letFall: (itemId: string) => void
  takeBack: (itemId: string) => void
  lift: (itemId: string) => void
}

export const countOf = (count: number) => `${String(count)} ${count === 1 ? 'book' : 'books'}`
/** What the next press of the ring does. */
export const willFall = (count: number) => `Pull again to let ${countOf(count)} fall. ${count === 1 ? 'It is' : 'They are'} gone for good.`

interface CrateState {
  raisedId: string | null
  gap: CrateGap | null
}

const AT_REST: CrateState = { raisedId: null, gap: null }

interface CrateOptions {
  engine: Engine | null
  feed: CrateFeed | null
  /** The user does something else, so the floor closes. */
  isElsewhere: boolean
  announce: (text: string) => void
  focusItem: (name: string) => void
}

/** The two steps of the crate. Nothing is lost before the second one. */
export function useCrate({ engine, feed, isElsewhere, announce, focusItem }: CrateOptions): CrateControls | null {
  const [state, setState] = useState<CrateState>(AT_REST)
  const ids = feed?.books.map(({ book }) => book.itemId) ?? []
  const { raisedId, gap } = state
  // A book that came or left on another device: the user must see the new number first.
  const isOutOfDate = (gap && !gap.isFinal && (gap.itemIds.some((itemId) => !ids.includes(itemId)) || (gap.isAll && gap.itemIds.length !== ids.length))) || (raisedId !== null && !ids.includes(raisedId))
  if (state !== AT_REST && !gap?.isFinal && (isElsewhere || isOutOfDate || !feed)) setState(AT_REST)
  if (!feed) return null

  const openGap = (itemIds: readonly string[], isAll: boolean) => {
    setState({ raisedId: isAll ? null : raisedId, gap: { itemIds, isAll, isFinal: false } })
    announce(`${countOf(itemIds.length)} will fall. The ${itemIds.length === 1 ? 'card falls' : 'cards fall'} too. Escape closes the floor.`)
  }
  const drop = async ({ itemIds, isAll }: CrateGap) => {
    // Two quick presses are one pull. The second one works when the books are at rest in the gap.
    if (engine && !engine.objects.crate.isGapOpen) return
    setState({ raisedId, gap: { itemIds, isAll, isFinal: true } })
    const isDone = await feed.empty(itemIds).catch(() => false)
    setState(AT_REST)
    announce(isDone ? `${countOf(itemIds.length)} fell through the floor.` : 'The floor closed again. The books are still in the crate.')
    focusItem('crate-ring')
  }
  return {
    books: feed.books,
    raisedId,
    gap,
    open: (itemId) => {
      if (gap?.isFinal) return
      setState({ raisedId: itemId, gap: null })
    },
    close: () => {
      if (state === AT_REST || gap?.isFinal) return false
      setState(AT_REST)
      return true
    },
    pull: () => {
      if (gap?.isFinal) return
      if (gap?.isAll) void drop(gap)
      else if (ids.length > 0) openGap(ids, true)
      else announce('The crate is empty.')
    },
    letFall: (itemId) => {
      if (gap?.isFinal) return
      if (gap && !gap.isAll && gap.itemIds[0] === itemId) void drop(gap)
      else openGap([itemId], false)
    },
    takeBack: (itemId) => {
      setState(AT_REST)
      feed.takeBack(itemId)
    },
    lift: (itemId) => {
      setState(AT_REST)
      feed.lift(itemId)
    },
  }
}
