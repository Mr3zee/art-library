import type { BookView, CrateBookView, CrateView, CrateViewModel } from 'art-library-client'
import { useEffect, useRef, useState } from 'react'
import { formats, say, t } from '../texts/texts.ts'
import { useLatest } from '../useLatest.ts'
import type { Engine } from './Engine.ts'
import { thingsOf, type CrateWords } from './objects/crateWords.ts'

/** The floor is open a little under these books, or they fall. */
export interface CrateGap {
  itemIds: readonly string[]
  /** All books of the crate, and not only one. */
  isAll: boolean
  /** The second pull waits for its answer. */
  isFinal: boolean
}

export interface CrateControls {
  words: CrateWords
  /** The words for some things of the crate, for example "2 cans and 1 case". */
  nameThings: (itemIds: readonly string[]) => string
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
  /** The reader can open this item. */
  canRead: (book: BookView) => boolean
  /** Opens the book. The reader can only read it. */
  read: (itemId: string) => void
}

/** What is lost with the book, for example "3 reads and a private note". `null` for a book with an empty card. */
export function writingOf({ book, privateNotes, crossedOutNotes }: CrateBookView): string | null {
  const count = book.reads.length
  const crossed = book.crossedOut.length + crossedOutNotes.length
  const parts = [count > 0 && t('crate.card.reads', { count }), book.opinion && t('crate.card.opinion'), privateNotes && t('crate.card.note'), crossed > 0 && t('crate.card.crossed', { count: crossed })]
  return formats().list(parts.filter((part) => typeof part === 'string')) || null
}

interface CrateOptions {
  words: CrateWords
  engine: Engine | null
  view: CrateView
  model: CrateViewModel
  /** The user does something else, so the floor closes and the raised book goes down. */
  isElsewhere: boolean
  announce: (text: string) => void
  focusItem: (name: string) => void
  lift: (itemId: string) => void
  canRead: CrateControls['canRead']
  read: (itemId: string) => void
}

/** The two steps of the crate. Nothing is lost before the second one. */
export function useCrate({ words, engine, view, model, isElsewhere, announce, focusItem, lift, canRead, read }: CrateOptions): CrateControls {
  const [raised, setRaised] = useState<string | null>(null)
  const { floor, floorItemIds, isFull, lastFall, notice } = view
  const books: readonly CrateBookView[] = view.books
  const isThere = (itemId: string | null) => books.some(({ book }) => book.itemId === itemId)
  const [wasElsewhere, setWasElsewhere] = useState(isElsewhere)
  if (isElsewhere !== wasElsewhere) setWasElsewhere(isElsewhere)
  // A press during the last motion of another thing counts, so the book comes up after that motion.
  if (raised !== null && ((isElsewhere && !wasElsewhere) || !isThere(raised))) setRaised(null)
  const raisedId = isThere(raised) && !isElsewhere ? raised : null
  const isFinal = floor === 'FALLING'
  const gap: CrateGap | null = floor === 'CLOSED' ? null : { itemIds: floorItemIds, isAll: raisedId === null || !floorItemIds.includes(raisedId), isFinal }

  const nameThings = (itemIds: readonly string[]) => thingsOf(words, itemIds, books)
  const sayNotEmptied = () => t('crate.not-emptied.spoken', { count: books.length, things: nameThings(books.map(({ book }) => book.itemId)) })
  const latest = useLatest({ announce, focusItem, sayNotEmptied })
  useEffect(() => {
    if (isElsewhere) model.closeFloor()
  }, [isElsewhere, model])
  const fallNumber = lastFall?.number ?? 0
  const seenFall = useRef(fallNumber)
  // The things that fell aren't in the crate any more, so their words stay here.
  const falling = useRef('')
  useEffect(() => {
    if (gap) falling.current = nameThings(gap.itemIds)
  })
  useEffect(() => {
    if (seenFall.current === fallNumber || !lastFall) return
    seenFall.current = fallNumber
    latest.announce(t('crate.fell.spoken', { things: falling.current }))
    latest.focusItem('crate-ring')
  }, [fallNumber, lastFall, latest])
  const kind = notice?.kind
  const text = notice ? say(notice.message) : undefined
  const wasFinal = useRef(false)
  useEffect(() => {
    // The room tells about a book without space when the hand lets it go.
    if (text !== undefined && kind !== 'NO_SPACE') latest.announce(wasFinal.current ? `${text} ${latest.sayNotEmptied()}` : text)
    wasFinal.current = isFinal
  }, [kind, text, isFinal, latest])

  const news = kind === 'CHANGED_ELSEWHERE' && !isElsewhere ? (text ?? null) : null
  const openFloor = (itemIds: readonly string[], open: () => void) => {
    open()
    announce(t('crate.will-fall.spoken', { count: itemIds.length, things: nameThings(itemIds) }))
  }
  /** Two quick presses are one pull. The second one works when the books are at rest in the gap. */
  const canDrop = () => !engine || engine.objects.crate.isGapOpen
  return {
    words,
    nameThings,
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
      } else announce(t('crate.nothing.spoken', words.kind))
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
      if (!crated?.origin) return
      const { book: { title }, origin: { shelfName } } = crated
      announce(shelfName ? t('crate.back.spoken', { title, shelf: shelfName }) : t('crate.back.cart.spoken', { title }))
    },
    lift: (itemId) => {
      if (isFinal) return
      model.closeFloor()
      setRaised(null)
      lift(itemId)
    },
    canRead,
    read: (itemId) => {
      if (isFinal) return
      model.closeFloor()
      read(itemId)
    },
  }
}
