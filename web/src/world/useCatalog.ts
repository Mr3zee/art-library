import type { BookcaseView, CardCatalogView, CardCatalogViewModel, UndoView, UndoViewModel } from 'art-library-client'
import { useEffect, useState } from 'react'
import { useLatest } from '../useLatest.ts'
import type { Engine } from './Engine.ts'
import { findBook, rowName } from './library.ts'
import { UNDO_MS, useSlipTime } from './slipTime.ts'

/** The three cards of a drawer: for one book, for all lines of a book by hand, and for a list of ISBNs. */
export type CardKind = 'find' | 'hand' | 'list'

/** The books that the user added a moment ago: one book, or a whole list. */
export interface AddedBooks {
  number: number
  itemIds: readonly string[]
  text: string
  isList: boolean
  startedAtMillis: number
  /** The slip lies still since this time, or `null`. */
  restedAtMillis: number | null
  windowMillis: number
}

interface Sources {
  engine: Engine | null
  view: BookcaseView
  catalog: CardCatalogView
  model: CardCatalogViewModel
  undo: UndoView
  undoModel: UndoViewModel
}

export type Catalog = ReturnType<typeof useCatalog>

/** The letters that fit on the slip. The place is more important than the end of a long title. */
const SLIP_LENGTH = 44
function fitTitle(place: string, title: string): string {
  const length = Math.max(12, SLIP_LENGTH - place.length)
  return title.length <= length ? title : `${title.slice(0, length).trimEnd()}…`
}

const isDone = (list: CardCatalogView['list']) => !!list && !list.isRunning && !list.lines.some(({ state }) => state === 'FAILED' || state === 'WAITING')

/** The open drawer of the card catalog, its cards, and the way of the new books out of the drawer. */
export function useCatalog({ engine, view, catalog, model, undo, undoModel }: Sources, focus: { focusItem: (name: string) => void; focusRoom: () => void }) {
  const { list, manual, inHand, lastPlaced } = catalog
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
  /** A book is in the drawer or on its way out or in, so the drawer stays open. */
  const [isInUse, setIsInUse] = useState(false)
  /** The shelf or the cart whose books are on their way back into the drawer. */
  const [backFrom, setBackFrom] = useState<string | null>(null)
  const [lastAdded, setLastAdded] = useState<Omit<AddedBooks, 'text' | 'restedAtMillis' | 'windowMillis'> | null>(null)
  /** The books of a list that ended. Its slip comes when all of them left the drawer. */
  const [ended, setEnded] = useState<readonly string[] | null>(null)

  const isPlacing = inHand?.isPlacing === true
  const isListRunning = list?.isRunning === true
  const placedNumber = lastPlaced?.number ?? 0
  const [last, setLast] = useState({ isPlacing, placedNumber, isListRunning })
  /** The answer is new. This render still has the old state of the card. */
  const isJustPlaced = last.placedNumber !== placedNumber
  if (last.isPlacing !== isPlacing || last.placedNumber !== placedNumber || last.isListRunning !== isListRunning) {
    setLast({ isPlacing, placedNumber, isListRunning })
    if (isJustPlaced) {
      setIsOpen(false)
      setKind('find')
    } else if (last.isPlacing && !isPlacing) setIsInUse(false)
    if (isListRunning) {
      setEnded(null)
      if (lastAdded?.isList) setLastAdded(null)
    } else if (last.isListRunning) {
      setEnded(list?.lines.flatMap(({ itemId }) => itemId ?? []) ?? [])
      // The last books can still be in the drawer. The effect of the list looks for them.
      setIsInUse(engine !== null)
    }
  }
  useEffect(() => {
    let number = model.getSnapshot().lastPlaced?.number
    return model.subscribe(() => {
      const placed = model.getSnapshot().lastPlaced
      if (!placed || placed.number === number) return
      ;({ number } = placed)
      setLastAdded({ number, itemIds: [placed.itemId], isList: false, startedAtMillis: Date.now() })
    })
  }, [model])
  useEffect(() => {
    if (!ended || isInUse) return
    // A state that is set in an effect needs its own turn.
    const timer = setTimeout(() => {
      setEnded(null)
      if (ended.length > 0) setLastAdded({ number: Date.now(), itemIds: ended, isList: true, startedAtMillis: Date.now() })
    })
    return () => {
      clearTimeout(timer)
    }
  }, [ended, isInUse])
  const { restedAtMillis, slipRested } = useSlipTime(lastAdded, () => {
    setLastAdded(null)
  })

  // The books come with a later change of the library. After the end, nothing more comes from the drawer.
  const placing = isPlacing ? inHand.book : null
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
      setIsInUse(engine.field.hasBooksInDrawer)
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
  const open = (index: number) => {
    const hasList = !!list && !isDone(list)
    if (isDone(list)) model.forgetList()
    setDrawer(index)
    setNextDrawer(null)
    setIsOpen(true)
    setIsCardThere(true)
    setIsTurned(false)
    // The other drawers have empty cards while a list has work to do.
    setKind(hasList && index === listDrawer ? 'list' : chosenKind === 'list' && (hasList || !catalog.listText) ? 'find' : manual && chosenKind === 'find' && !catalog.text ? 'hand' : chosenKind)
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
      if (!isOpen && nextDrawer !== null) open(nextDrawer)
    },
  })

  const { problem } = undo
  const found = lastAdded && !problem ? lastAdded.itemIds.flatMap((itemId) => findBook(view, itemId) ?? []) : []
  const [first] = found
  const place = first && (first.row === view.cart ? `On ${rowName(first.row)}` : `On the shelf ${rowName(first.row)}`)
  const added: AddedBooks | null = lastAdded && first && place !== undefined ? {
    ...lastAdded,
    itemIds: found.map(({ placed }) => placed.book.itemId),
    text: lastAdded.isList ? `${place}: ${String(found.length)} new ${found.length === 1 ? 'book' : 'books'}.` : `${place}: ${fitTitle(place, first.placed.book.title)}`,
    restedAtMillis,
    windowMillis: UNDO_MS,
  } : null
  const kind: CardKind = chosenKind === 'hand' && (!manual || inHand) ? 'find' : chosenKind
  if (isCardOut && !isCardThere && !isJustPlaced) setIsCardThere(true)
  const isDrawerOpen = isOpen || isCardThere || isPlacing || isInUse
  const openDrawers = [...new Set([...(isDrawerOpen ? [drawer] : []), ...(isListRunning || (isInUse && ended) ? [listDrawer] : [])])]
  /** Puts the card away. @param isKey the focus of the keyboard goes back to the drawer */
  const putAway = (isKey = false) => {
    close()
    if (isKey) focus.focusItem(`drawer-${String(drawer)}`)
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
    /** The shelf or the cart at the other end of the way of the books, or `null`. The card makes way for them. */
    listTarget: isListRunning || (isInUse && ended) ? (list?.rowId ?? null) : isInUse ? backFrom : null,
    turnTo: (next: CardKind) => {
      if (next === 'hand') model.writeByHand()
      setIsTurned(false)
      setKind(next)
    },
    turn: setIsTurned,
    close: putAway,
    /** The Escape key goes one step back: to the first side of the card, and then out of the drawer. */
    back: (isKey = false) => {
      if (isTurned && !(kind === 'find' && !inHand) && !(kind === 'list' && list)) setIsTurned(false)
      else putAway(isKey)
    },
    /** @param rowId the ID of a shelf, or `null` for the cart */
    place: (rowId: string | null) => {
      if (engine) setIsInUse(true)
      setBackFrom(null)
      setIsTurned(false)
      focus.focusRoom()
      if (rowId === null) model.placeOnCart()
      else model.placeOnShelf(rowId)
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
    added,
    slipRested,
    takeBack: () => {
      if (!added) return
      setLastAdded(null)
      const from = added.isList ? listDrawer : drawer
      if (engine?.sendBack(added.itemIds, from)) {
        if (!isCardThere) setDrawer(from)
        setBackFrom(first?.row.id ?? null)
        setIsInUse(true)
      }
      undoModel.takeBack([...added.itemIds])
      if (added.isList && isDone(list)) model.forgetList()
    },
    forgetAdded: () => {
      setLastAdded(null)
    },
  }
}
