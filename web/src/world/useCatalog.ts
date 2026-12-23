import type { BookcaseView, CardCatalogView, CardCatalogViewModel, UndoView, UndoViewModel } from 'art-library-client'
import { useEffect, useState } from 'react'
import { useLatest } from '../useLatest.ts'
import type { Engine } from './Engine.ts'
import { findBook, rowName } from './library.ts'

/** The user can take a new book back in this time, as long as a removal. */
const UNDO_MS = 8000

/** What the user writes on the card: one book to find, all lines of a book by hand, or a list of ISBNs. */
export type CardSide = 'find' | 'hand' | 'list'

/** A book that the user added a moment ago. */
export interface AddedBook {
  number: number
  itemId: string
  text: string
  startedAtMillis: number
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

/** The open drawer of the card catalog, its card, and the way of the new books out of the drawer. */
export function useCatalog({ engine, view, catalog, model, undo, undoModel }: Sources, focus: { focusItem: (name: string) => void; focusRoom: () => void }) {
  const [drawer, setDrawer] = useState(0)
  const [isOpen, setIsOpen] = useState(false)
  const [chosenSide, setSide] = useState<CardSide>('find')
  /** A book is in the drawer or on its way out or in, so the drawer stays open. */
  const [isInUse, setIsInUse] = useState(false)
  const [lastAdded, setLastAdded] = useState<Pick<AddedBook, 'number' | 'itemId' | 'startedAtMillis'> | null>(null)

  const isPlacing = catalog.inHand?.isPlacing === true
  const isListRunning = catalog.list?.isRunning === true
  const placedNumber = catalog.lastPlaced?.number ?? 0
  const [last, setLast] = useState({ isPlacing, placedNumber })
  if (last.isPlacing !== isPlacing || last.placedNumber !== placedNumber) {
    setLast({ isPlacing, placedNumber })
    if (last.placedNumber !== placedNumber) setIsOpen(false)
    else if (last.isPlacing && !isPlacing) setIsInUse(false)
  }
  useEffect(() => {
    let number = model.getSnapshot().lastPlaced?.number
    return model.subscribe(() => {
      const placed = model.getSnapshot().lastPlaced
      if (!placed || placed.number === number) return
      ;({ number } = placed)
      setLastAdded({ number, itemId: placed.itemId, startedAtMillis: Date.now() })
    })
  }, [model])
  useEffect(() => {
    if (!lastAdded) return
    const timer = setTimeout(() => {
      setLastAdded(null)
    }, UNDO_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [lastAdded])

  // The books come with a later change of the library. After the end, nothing more comes from the drawer.
  useEffect(() => {
    if (!engine || !(isPlacing || isListRunning)) return
    engine.expectBooks(drawer, isListRunning)
    return () => {
      engine.expectBooks(null)
      if (isListRunning) setIsInUse(engine.field.hasBooksInDrawer)
    }
  }, [engine, drawer, isPlacing, isListRunning])

  // The books of a stopped graphics card don't fly on.
  useEffect(
    () => () => {
      setIsInUse(false)
    },
    [engine],
  )

  const close = () => {
    setIsOpen(false)
  }
  const { toggle } = useLatest({
    toggle: (index: number) => {
      if (isOpen && drawer === index) {
        close()
        return
      }
      setDrawer(index)
      setIsOpen(true)
      if (catalog.list) setSide('list')
      else if (catalog.manual) setSide('hand')
      else setSide('find')
    },
  })
  const { problem } = undo
  const found = lastAdded && !problem ? findBook(view, lastAdded.itemId) : null
  const added: AddedBook | null = lastAdded && found && { ...lastAdded, text: `${found.placed.book.title} is on ${found.row === view.cart ? rowName(found.row) : `the shelf ${rowName(found.row)}`}.`, windowMillis: UNDO_MS }
  const side: CardSide = chosenSide === 'hand' && (!catalog.manual || catalog.inHand) ? 'find' : chosenSide
  // The card is in the drawer while the server puts its book into the library. After a failure it comes back.
  const isCardOut = isOpen && !isPlacing
  return {
    drawer,
    isCardOut,
    side,
    turnTo: (next: CardSide) => {
      if (next === 'hand') model.writeByHand()
      setSide(next)
    },
    /** Puts the card away. @param isKey the focus of the keyboard goes back to the drawer */
    close: (isKey = false) => {
      close()
      if (isKey) focus.focusItem(`drawer-${String(drawer)}`)
    },
    /** @param rowId the ID of a shelf, or `null` for the cart */
    place: (rowId: string | null) => {
      if (engine) setIsInUse(true)
      focus.focusRoom()
      if (rowId === null) model.placeOnCart()
      else model.placeOnShelf(rowId)
    },
    drawerState: { openDrawer: isOpen || isPlacing || isListRunning || isInUse ? drawer : null, cardDrawer: isCardOut ? drawer : null, toggle },
    onDrawerFree: () => {
      setIsInUse(false)
    },
    added,
    takeBack: () => {
      if (!added) return
      setLastAdded(null)
      if (engine?.sendBack(added.itemId, drawer)) setIsInUse(true)
      undoModel.takeBack(added.itemId)
    },
    forgetAdded: () => {
      setLastAdded(null)
    },
  }
}
