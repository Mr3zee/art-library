import type { CrateBookView, CrateView, CrateViewModel } from 'art-library-client'
import { useEffect, useRef, useState } from 'react'
import { useLatest } from '../useLatest.ts'
import type { Engine } from './Engine.ts'

/** The floor is open a little under these books, or they fall. */
export interface CrateGap {
  itemIds: readonly string[]
  /** All books of the crate, and not only one. */
  isAll: boolean
  /** The second pull waits for its answer. */
  isFinal: boolean
}

export interface CrateControls {
  /** From the oldest to the newest one. A book from the crate stays in the list while the hand has it, so its place stays free. */
  books: readonly CrateBookView[]
  isFull: boolean
  /** The book that stands higher and shows its strip. */
  raisedId: string | null
  gap: CrateGap | null
  /** Another device changed the crate, and the reader didn't put the strip away that says it. */
  news: string | null
  /** The server didn't save the last change, or `null`. The note over the bookcase says it. */
  problem: { text: string; takeAway: () => void } | null
  /** The book stands higher and shows its strip. */
  raise: (itemId: string) => void
  /** Closes the floor, lets the raised book down, or puts the news away. @returns `false` when there was nothing to close */
  close: () => boolean
  /** One pull at the ring. */
  pull: () => void
  letFall: (itemId: string) => void
  takeBack: (itemId: string) => void
  /** Takes the book into the hand. */
  lift: (itemId: string) => void
  /** Opens the book. The reader can only read it. */
  read: (itemId: string) => void
}

export const countOf = (count: number) => `${String(count)} ${count === 1 ? 'book' : 'books'}`
/** What the next press of the ring does. */
export const willFall = (count: number) => `Pull again to let ${countOf(count)} fall. ${count === 1 ? 'It is' : 'They are'} gone for good.`

/** What is lost with the book, for example "3 reads, a private note". `null` for a book with an empty card. */
export function writingOf({ book, privateNotes }: CrateBookView): string | null {
  const reads = book.reads.length
  return [reads > 0 && `${String(reads)} ${reads === 1 ? 'read' : 'reads'}`, book.opinion && 'an opinion', privateNotes && 'a private note'].filter(Boolean).join(', ') || null
}

/** The place that takes the book back, or `null` when its shelf is gone. */
export const originOf = ({ origin }: CrateBookView): string | null => (origin ? (origin.shelfName ?? 'the cart') : null)

interface CrateOptions {
  engine: Engine | null
  view: CrateView
  model: CrateViewModel
  /** The user does something else, so the floor closes. */
  isElsewhere: boolean
  announce: (text: string) => void
  focusItem: (name: string) => void
  lift: (itemId: string) => void
  read: (itemId: string) => void
}

/** The two steps of the crate. Nothing is lost before the second one. */
export function useCrate({ engine, view, model, isElsewhere, announce, focusItem, lift, read }: CrateOptions): CrateControls {
  const [raised, setRaised] = useState<string | null>(null)
  const { floor, floorItemIds, isFull, lastFall, notice } = view
  const books: readonly CrateBookView[] = view.books
  const isThere = (itemId: string | null) => books.some(({ book }) => book.itemId === itemId)
  if (raised !== null && (isElsewhere || !isThere(raised))) setRaised(null)
  const raisedId = isThere(raised) && !isElsewhere ? raised : null
  const isFinal = floor === 'FALLING'
  const gap: CrateGap | null = floor === 'CLOSED' ? null : { itemIds: floorItemIds, isAll: raisedId === null || !floorItemIds.includes(raisedId), isFinal }

  const latest = useLatest({ announce, focusItem })
  useEffect(() => {
    if (isElsewhere) model.closeFloor()
  }, [isElsewhere, model])
  const fallNumber = lastFall?.number ?? 0
  const seenFall = useRef(fallNumber)
  useEffect(() => {
    if (seenFall.current === fallNumber || !lastFall) return
    seenFall.current = fallNumber
    latest.announce(`${countOf(lastFall.itemIds.length)} fell through the floor.`)
    latest.focusItem('crate-ring')
  }, [fallNumber, lastFall, latest])
  const { kind, text } = notice ?? {}
  const wasFinal = useRef(false)
  useEffect(() => {
    // The room tells about a book without space when the hand lets it go.
    if (text !== undefined && kind !== 'NO_SPACE') latest.announce(wasFinal.current ? `${text} The floor closed again. The books are still in the crate.` : text)
    wasFinal.current = isFinal
  }, [kind, text, isFinal, latest])

  const news = kind === 'CHANGED_ELSEWHERE' && !isElsewhere ? (text ?? null) : null
  const openFloor = (itemIds: readonly string[], open: () => void) => {
    open()
    announce(`${countOf(itemIds.length)} will fall. The ${itemIds.length === 1 ? 'card falls' : 'cards fall'} too. Escape closes the floor.`)
  }
  /** Two quick presses are one pull. The second one works when the books are at rest in the gap. */
  const canDrop = () => !engine || engine.objects.crate.isGapOpen
  return {
    books,
    isFull,
    raisedId,
    gap,
    news,
    problem: kind === 'NOT_SAVED' && text !== undefined ? { text, takeAway: () => { model.dismissNotice() } } : null,
    raise: (itemId) => {
      if (isFinal) return
      model.closeFloor()
      model.dismissNotice()
      setRaised(itemId)
    },
    close: () => {
      if (isFinal || (!gap && raisedId === null && news === null)) return false
      model.closeFloor()
      if (news !== null) model.dismissNotice()
      setRaised(null)
      return true
    },
    pull: () => {
      if (isFinal) return
      if (gap?.isAll) {
        if (canDrop()) model.empty()
      } else if (books.length > 0) {
        setRaised(null)
        openFloor(books.map(({ book }) => book.itemId), () => { model.openFloor() })
      } else announce('The crate is empty. Lift a book with Space, and press Delete to give it away.')
    },
    letFall: (itemId) => {
      if (isFinal) return
      if (gap && !gap.isAll) {
        if (canDrop()) model.dropOne(itemId)
      } else openFloor([itemId], () => { model.openFloorUnder(itemId) })
    },
    takeBack: (itemId) => {
      if (isFinal) return
      const crated = books.find(({ book }) => book.itemId === itemId)
      model.takeBack(itemId)
      if (crated?.origin) announce(`${crated.book.title} is back on ${originOf(crated) ?? ''}.`)
    },
    lift: (itemId) => {
      if (isFinal) return
      model.closeFloor()
      setRaised(null)
      lift(itemId)
    },
    read: (itemId) => {
      if (isFinal) return
      model.closeFloor()
      read(itemId)
    },
  }
}
