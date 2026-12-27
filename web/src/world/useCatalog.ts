import type { BookcaseView } from 'art-library-client'
import { useEffect, useRef, useState } from 'react'
import { t } from '../texts/texts.ts'
import { useLatest } from '../useLatest.ts'
import type { Engine } from './Engine.ts'
import { findBook } from './library.ts'
import type { CatalogModel, CatalogState } from './papers/catalogKind.ts'
import type { CatalogDescription } from './rooms/RoomDescription.ts'

/** The three cards of a drawer: for one book, for all lines of a book by hand, and for a list of ISBNs. */
export type CardKind = 'find' | 'hand' | 'list'

/** New books that a screen reader still has to announce: one book, or a whole list. */
interface Arrival {
  itemIds: readonly string[]
  isList: boolean
}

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
  announce: (text: string) => void
}

export type Catalog = ReturnType<typeof useCatalog>

const isDone = (list: CatalogState['list']) => !!list && !list.isRunning && !list.lines.some(({ state }) => state === 'FAILED' || state === 'WAITING')

/** The open drawer of the card catalog, its cards, and the way of the new books out of the drawer. */
export function useCatalog(
  { engine, view, catalog, model, description, count, hasCards, announce }: Sources,
  focus: { focusItem: (name: string) => void; focusRoom: () => void; showItem: (itemId: string) => void },
) {
  const { list, hasManual, hand, lastPlaced, correctedId } = catalog
  const [drawer, setDrawer] = useState(0)
  /** The drawer of the list. The user can open another one while the books come. */
  const [listDrawer, setListDrawer] = useState(0)
  const [isOpen, setIsOpen] = useState(false)
  /** The cards aren't completely in their drawer yet. */
  const [isCardThere, setIsCardThere] = useState(false)
  /** The drawer that opens after the cards of the last one are away. */
  const [nextDrawer, setNextDrawer] = useState<number | null>(null)
  const [chosenKind, setKind] = useState<CardKind>('find')
  const [isTurned, setIsTurned] = useState(false)
  /** A book is in the drawer or on its way out, so the drawer stays open. */
  const [isInUse, setIsInUse] = useState(false)
  const [arrival, setArrival] = useState<Arrival | null>(null)
  /** The books of a list that ended. The room announces them when all of them left the drawer. */
  const [ended, setEnded] = useState<readonly string[] | null>(null)

  const isPlacing = hand?.isPlacing === true
  const isListRunning = list?.isRunning === true
  const placedNumber = lastPlaced?.number ?? 0
  const [last, setLast] = useState({ model, isPlacing, placedNumber, isListRunning, correctedId, hasManual })
  /** The item whose card the reader saved or tore up. The room shows it. */
  const [corrected, setCorrected] = useState<{ itemId: string } | null>(null)
  // The catalog of the next room has its own state.
  if (last.model !== model) setLast({ model, isPlacing, placedNumber, isListRunning, correctedId, hasManual })
  /** The answer is new. This render still has the old state of the card. */
  const isJustPlaced = last.model === model && last.placedNumber !== placedNumber
  if (last.model === model && (last.isPlacing !== isPlacing || last.placedNumber !== placedNumber || last.isListRunning !== isListRunning || last.correctedId !== correctedId || last.hasManual !== hasManual)) {
    setLast({ model, isPlacing, placedNumber, isListRunning, correctedId, hasManual })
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
    } else if (last.isPlacing && !isPlacing) setIsInUse(false)
    if (isListRunning) {
      setEnded(null)
    } else if (last.isListRunning) {
      setEnded(list?.lines.flatMap(({ itemId }) => itemId ?? []) ?? [])
      // The last books can still be in the drawer. The effect of the list looks for them.
      setIsInUse(engine !== null)
    }
  }
  useEffect(() => {
    let number = model.lastPlaced()?.number
    return model.subscribe(() => {
      const placed = model.lastPlaced()
      if (!placed || placed.number === number) return
      ;({ number } = placed)
      setArrival({ itemIds: [placed.itemId], isList: false })
    })
  }, [model])
  useEffect(() => {
    if (!ended || isInUse) return
    // A state that is set in an effect needs its own turn.
    const timer = setTimeout(() => {
      setEnded(null)
      if (ended.length > 0) setArrival({ itemIds: ended, isList: true })
    })
    return () => {
      clearTimeout(timer)
    }
  }, [ended, isInUse])
  // The books can come with a later change of the library than the answer.
  const arrivalText = arrival && describeArrival(view, arrival, description.added)
  const announced = useRef<Arrival | null>(null)
  const latest = useLatest({ announce, showItem: focus.showItem })
  useEffect(() => {
    if (arrivalText === null || announced.current === arrival) return
    announced.current = arrival
    latest.announce(arrivalText)
  }, [arrival, arrivalText, latest])

  useEffect(() => {
    if (corrected) latest.showItem(corrected.itemId)
  }, [corrected, latest])

  // The books come with a later change of the library. After the end, nothing more comes from the drawer.
  const placing = isPlacing ? hand.book : null
  useEffect(() => {
    if (!engine || !placing) return
    engine.expectBook(placing, drawer)
    return () => {
      engine.expectBook(null, drawer)
    }
  }, [engine, drawer, placing])
  useEffect(() => {
    if (!engine || !isListRunning) return
    engine.expectList(listDrawer)
    return () => {
      engine.expectList(null)
      setIsInUse(engine.hasBooksInDrawer)
    }
  }, [engine, listDrawer, isListRunning])
  // A book doesn't leave the drawer through a card that goes down into it.
  useEffect(() => {
    engine?.field.block(isCardThere)
  }, [engine, isCardThere])

  // The books of a stopped graphics card don't fly on.
  useEffect(
    () => () => {
      setIsInUse(false)
    },
    [engine],
  )

  const close = () => {
    setIsOpen(false)
    setNextDrawer(null)
  }
  /** @param side the card that comes out, or `null` for the usual one of the drawer */
  const open = (index: number, side: CardKind | null = null) => {
    const hasList = !!list && !isDone(list)
    const { letters, side: own } = description.opens(index, count)
    if (isDone(list)) model.forgetList()
    setDrawer(index)
    setNextDrawer(null)
    setIsOpen(true)
    setIsCardThere(hasCards)
    setIsTurned(false)
    // The other drawers have empty cards while a list has work to do.
    model.look(letters)
    // An item in the hand has no place yet, so its card comes first.
    const first = side ?? (own === 'hand' && hand && !hand.owned ? 'find' : own)
    if (first === 'hand' && side === null) model.writeByHand()
    setKind(first ?? (hasList && index === listDrawer ? 'list' : chosenKind === 'list' && (hasList || !catalog.listText) ? 'find' : hasManual && chosenKind === 'find' && !catalog.text ? 'hand' : chosenKind))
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
  const isDrawerOpen = isOpen || isCardThere || isPlacing || isInUse
  const openDrawers = [...new Set([...(isDrawerOpen ? [drawer] : []), ...(isListRunning || (isInUse && ended) ? [listDrawer] : [])])]
  /** Puts the card away. @param isKey the focus of the keyboard goes back to the drawer */
  const putAway = (isKey = false) => {
    close()
    if (isKey) focus.focusItem(`drawer-${String(drawer)}`)
  }
  /** The item goes to its place. Without a lift, it comes out of the drawer, so the drawer stays open until then. */
  const send = (action: () => void) => {
    if (engine && !engine.objects.lift) setIsInUse(true)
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
    /** The shelf or the cart that gets the books of the list, or `null`. The card makes way for them. */
    listTarget: isListRunning || (isInUse && ended) ? (list?.rowId ?? null) : null,
    turnTo: (next: CardKind) => {
      if (next === 'hand') model.writeByHand()
      setIsTurned(false)
      setKind(next)
    },
    turn: setIsTurned,
    close: putAway,
    /** The Escape key goes one step back: to the first side of the card, and then out of the drawer. */
    back: (isKey = false) => {
      if (isTurned && !(kind === 'find' && !hand) && !(kind === 'list' && list)) setIsTurned(false)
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
    /** The books of the list go to a shelf or to the cart. */
    startList: (rowId: string) => {
      setIsTurned(false)
      setListDrawer(drawer)
      model.addList(catalog.listText, rowId)
    },
    drawerState: { openDrawers, cardDrawer: isCardOut ? drawer : null, toggle },
    onCardGone,
    onDrawerFree: () => {
      setIsInUse(false)
    },
  }
}

/** Where the new books are, or `null` while the room doesn't have them. */
function describeArrival(view: BookcaseView, { itemIds, isList }: Arrival, added: CatalogDescription['added']): string | null {
  const found = itemIds.flatMap((itemId) => findBook(view, itemId) ?? [])
  const [first] = found
  if (!first) return null
  const { row, placed } = first
  const shelf = row === view.cart ? null : row.name
  // Only books come from a list.
  if (isList) return shelf === null ? t('catalog.list.added.cart.spoken', { count: found.length }) : t('catalog.list.added.spoken', { shelf, count: found.length })
  return added(shelf, placed.book.title)
}
