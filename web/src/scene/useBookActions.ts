import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { useLatest } from '../useLatest.ts'
import { findNeighbor, findTabStop, type Step } from './books.ts'
import { findSpot, type Scene, type Spot } from './rows.ts'

const STEPS: Record<string, Step> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  Home: 'home',
  End: 'end',
}

interface BookActionsOptions {
  scene: Scene
  room: RefObject<HTMLElement | null>
  /** Another object has the hand of the user. */
  isBusy: boolean
  revealBoard: (spot: Spot) => void
  onOpen: (itemId: string) => void
  onLift: (itemId: string) => void
  onPress: (event: PointerEvent<HTMLElement>, itemId: string) => void
}

/** The keyboard and the focus on the books of the boards. */
export function useBookActions({ scene, room, isBusy, revealBoard, onOpen, onLift, onPress }: BookActionsOptions) {
  /** The book of each row that had the focus last. */
  const [focusedIds, setFocusedIds] = useState<Record<string, string>>({})
  const [request, setRequest] = useState<{ itemId: string; isForced: boolean } | null>(null)

  const [focusedId, setFocusedId] = useState<string | null>(null)

  // The book is in the DOM only after the render that sets the request, or after the scroll to its board.
  const openRequest = useRef<typeof request>(null)
  useEffect(() => {
    openRequest.current = request
  }, [request])
  useEffect(() => {
    const current = openRequest.current
    const book = current && room.current?.querySelector<HTMLElement>(`[data-item="${CSS.escape(current.itemId)}"]`)
    if (!book) return
    openRequest.current = null
    const isElsewhere = document.activeElement !== document.body && document.activeElement !== room.current
    if (current.isForced || !isElsewhere) book.focus({ preventScroll: true })
  })

  const goTo = (itemId: string | null | undefined) => {
    const spot = itemId && findSpot(scene, itemId)
    if (!spot) return
    revealBoard(spot)
    setRequest({ itemId, isForced: true })
  }

  const actions = useLatest({
    onPress: (event: PointerEvent<HTMLElement>, itemId: string) => {
      if (!isBusy) onPress(event, itemId)
    },
    onActivate: (itemId: string) => {
      if (!isBusy) onOpen(itemId)
    },
    onBlur: () => {
      setFocusedId(null)
    },
    onEnter: (rowId: string) => {
      const row = [...scene.view.shelves, scene.view.cart].find((each) => each.id === rowId)
      goTo(row && (findTabStop(row.books, focusedIds[rowId]) ?? row.books[0]?.book.itemId))
    },
    onFocus: (itemId: string) => {
      setFocusedId(itemId)
      const row = findSpot(scene, itemId)?.row
      if (row && focusedIds[row.id] !== itemId) setFocusedIds({ ...focusedIds, [row.id]: itemId })
    },
    onKey: (event: KeyboardEvent<HTMLElement>, itemId: string) => {
      if (isBusy) return
      const step = STEPS[event.key]
      if (event.key === 'Enter') onOpen(itemId)
      else if (event.key === ' ' || event.key === 'm') {
        onLift(itemId)
        room.current?.focus({ preventScroll: true })
      } else if (step) {
        goTo(findNeighbor(scene, itemId, step))
      } else return
      event.preventDefault()
      // The same key press must not reach the listener for the book in the hand.
      event.stopPropagation()
    },
  })

  return {
    actions,
    focusedIds,
    /** The book that has the focus now, or `null`. */
    focusedId,
    /** A book that landed takes the focus only when no other object has it. */
    requestFocus: (itemId: string, when: 'always' | 'unless-elsewhere') => {
      setRequest({ itemId, isForced: when === 'always' })
    },
  }
}
