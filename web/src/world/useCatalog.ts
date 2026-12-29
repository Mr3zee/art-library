import type { BookcaseView } from 'art-library-client'
import { useEffect, useRef, useState } from 'react'
import { useLatest } from '../useLatest.ts'
import type { Engine } from './Engine.ts'
import { findBook } from './library.ts'
import type { CatalogModel, CatalogState } from './papers/catalogKind.ts'
import type { CatalogDescription } from './rooms/RoomDescription.ts'

/** The three cards of a drawer: for one book, for all lines of a book by hand, and for a list of ISBNs. */
export type CardKind = 'find' | 'hand' | 'list'

interface Sources {
  engine: Engine | null
  view: BookcaseView
  catalog: CatalogState
  model: CatalogModel
  /** The drawers of this room. */
  description: CatalogDescription
  /** The number of the drawers. */
  count: number
  /** The script with the cards is there. Without it, an open drawer waits for its card. */
  hasCards: boolean
  /** The search for a list runs, or it stopped with a problem. */
  hasListWork: boolean
  announce: (text: string) => void
}

export type Catalog = ReturnType<typeof useCatalog>

/** The open drawer of the card catalog and its cards. */
export function useCatalog(
  { engine, view, catalog, model, description, count, hasCards, hasListWork, announce }: Sources,
  focus: { focusItem: (name: string) => void; focusRoom: () => void; showItem: (itemId: string) => void },
) {
  const { hasManual, hand, lastPlaced, correctedId } = catalog
  const [drawer, setDrawer] = useState(0)
  const [isOpen, setIsOpen] = useState(false)
  /** The cards aren't completely in their drawer yet. */
  const [isCardThere, setIsCardThere] = useState(false)
  /** The drawer that opens after the cards of the last one are away. */
  const [nextDrawer, setNextDrawer] = useState<number | null>(null)
  const [chosenKind, setKind] = useState<CardKind>('find')
  const [isTurned, setIsTurned] = useState(false)
  /** The new item that a screen reader still has to announce. */
  const [arrival, setArrival] = useState<{ itemId: string } | null>(null)

  const isPlacing = hand?.isPlacing === true
  const placedNumber = lastPlaced?.number ?? 0
  const [last, setLast] = useState({ model, isPlacing, placedNumber, correctedId, hasManual })
  /** The item whose card the reader saved or tore up. The room shows it. */
  const [corrected, setCorrected] = useState<{ itemId: string } | null>(null)
  // The catalog of the next room has its own state.
  if (last.model !== model) setLast({ model, isPlacing, placedNumber, correctedId, hasManual })
  /** The answer is new. This render still has the old state of the card. */
  const isJustPlaced = last.model === model && last.placedNumber !== placedNumber
  if (last.model === model && (last.isPlacing !== isPlacing || last.placedNumber !== placedNumber || last.correctedId !== correctedId || last.hasManual !== hasManual)) {
    setLast({ model, isPlacing, placedNumber, correctedId, hasManual })
    // The card of the saved item starts with its first side.
    if (last.hasManual && !hasManual) setIsTurned(false)
    if (last.correctedId !== null && !hasManual && isOpen) {
      setIsOpen(false)
      setKind('find')
      setCorrected({ itemId: last.correctedId })
    }
    if (isJustPlaced) {
      setIsOpen(false)
      setKind('find')
    }
  }
  useEffect(() => {
    let number = model.lastPlaced()?.number
    return model.subscribe(() => {
      const placed = model.lastPlaced()
      if (!placed || placed.number === number) return
      ;({ number } = placed)
      setArrival({ itemId: placed.itemId })
    })
  }, [model])
  // The books can come with a later change of the library than the answer.
  const arrivalText = arrival && describeArrival(view, arrival.itemId, description.added)
  const announced = useRef<typeof arrival>(null)
  const latest = useLatest({ announce, showItem: focus.showItem })
  useEffect(() => {
    if (arrivalText === null || announced.current === arrival) return
    announced.current = arrival
    latest.announce(arrivalText)
  }, [arrival, arrivalText, latest])

  useEffect(() => {
    if (corrected) latest.showItem(corrected.itemId)
  }, [corrected, latest])

  // The book comes with a later change of the library.
  const placing = isPlacing ? hand.book : null
  useEffect(() => {
    if (!engine || !placing) return
    engine.expectBook(placing)
    return () => {
      engine.expectBook(null)
    }
  }, [engine, placing])
  // The new book comes when its card is back in the drawer.
  useEffect(() => {
    engine?.field.block(isCardThere)
  }, [engine, isCardThere])

  const close = () => {
    setIsOpen(false)
    setNextDrawer(null)
  }
  /** @param side the card that comes out, or `null` for the usual one of the drawer */
  const open = (index: number, side: CardKind | null = null) => {
    const { letters, side: own } = description.opens(index, count)
    setDrawer(index)
    setNextDrawer(null)
    setIsOpen(true)
    setIsCardThere(hasCards)
    setIsTurned(false)
    model.look(letters)
    // An item in the hand has no place yet, so its card comes first.
    const first = side ?? (own === 'hand' && hand && !hand.owned ? 'find' : own)
    if (first === 'hand' && side === null) model.writeByHand()
    setKind(first ?? (hasListWork ? 'list' : chosenKind === 'list' && !catalog.listText ? 'find' : hasManual && chosenKind === 'find' && !catalog.text ? 'hand' : chosenKind))
    engine?.revealDrawer(index)
  }
  // The card is in the drawer while the server puts its book into the library. After a failure it comes back.
  const isCardOut = isOpen && !isPlacing
  const { toggle, onCardGone } = useLatest({
    toggle: (index: number) => {
      if (isOpen && drawer === index) close()
      else if (isCardThere && drawer !== index) {
        setIsOpen(false)
        setNextDrawer(index)
      } else open(index)
    },
    onCardGone: () => {
      // The server can answer later than the card is in the drawer. The book waits for the card and not for the answer.
      if (isCardOut) return
      setIsCardThere(false)
      if (isOpen) return
      if (nextDrawer === null) model.look(null)
      else open(nextDrawer)
    },
  })

  const kind: CardKind = chosenKind === 'hand' && (!hasManual || hand) ? 'find' : chosenKind
  if (isCardOut && hasCards && !isCardThere && !isJustPlaced) setIsCardThere(true)
  const isDrawerOpen = isOpen || isCardThere || isPlacing
  const openDrawers = isDrawerOpen ? [drawer] : []
  /** Puts the card away. @param isKey the focus of the keyboard goes back to the drawer */
  const putAway = (isKey = false) => {
    close()
    if (isKey) focus.focusItem(`drawer-${String(drawer)}`)
  }
  /** The item goes to its place. */
  const send = (action: () => void) => {
    setIsTurned(false)
    focus.focusRoom()
    action()
  }
  return {
    drawer,
    isOpen,
    /** The card is out of its drawer, also on its way back. */
    isCardThere,
    isCardOut,
    kind,
    /** The other side of the card is in front. */
    isTurned,
    turnTo: (next: CardKind) => {
      if (next === 'hand') model.writeByHand()
      setIsTurned(false)
      setKind(next)
    },
    turn: setIsTurned,
    close: putAway,
    /** The Escape key goes one step back: to the first side of the card, and then out of the drawer. */
    back: (isKey = false) => {
      if (isTurned && !(kind === 'find' && !hand)) setIsTurned(false)
      else putAway(isKey)
    },
    /** @param rowId the ID of a shelf, or `null` for the cart */
    place: (rowId: string | null) => {
      send(() => {
        if (rowId === null) model.placeOnCart()
        else model.placeOnShelf(rowId)
      })
    },
    /** Opens the filled card of an item that the reader wrote by hand. An unfinished card of something else comes first, and says so. */
    correct: (itemId: string) => {
      const at = description.correctsIn(drawer, count)
      if (isOpen && isCardThere) setIsTurned(false)
      else open(at, 'hand')
      model.correct(itemId)
      setKind('hand')
    },
    /** What the slip says, until the reader answers it. */
    problem: catalog.problem && {
      ...catalog.problem,
      tryAgain: () => {
        if (hasManual) model.tryAgain()
        else send(model.tryAgain)
      },
      leave: model.dismissProblem,
    },
    /** Opens the card by hand for a line of a list that has no book. The model has its text already. */
    writeLine: () => {
      open(description.correctsIn(drawer, count), 'hand')
    },
    drawerState: { openDrawers, cardDrawer: isCardOut ? drawer : null, toggle },
    onCardGone,
  }
}

/** Where the new books are, or `null` while the room doesn't have them. */
function describeArrival(view: BookcaseView, itemId: string, added: CatalogDescription['added']): string | null {
  const found = findBook(view, itemId)
  if (!found) return null
  const { row, placed } = found
  const shelf = row === view.cart ? null : row.name
  return added(shelf, placed.book.title)
}
