import { useEffect, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { useLatest } from '../useLatest.ts'
import { findNeighbor, type Step } from './books.ts'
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

  const focusBook = (itemId: string) => {
    room.current?.querySelector<HTMLElement>(`[data-item="${CSS.escape(itemId)}"]`)?.focus({ preventScroll: true })
  }

  // The book is on the board again only after the render that sets the request.
  useEffect(() => {
    if (!request) return
    const isElsewhere = document.activeElement !== document.body && document.activeElement !== room.current
    if (request.isForced || !isElsewhere) {
      room.current
        ?.querySelector<HTMLElement>(`[data-item="${CSS.escape(request.itemId)}"]`)
        ?.focus({ preventScroll: true })
    }
  }, [request, room])

  const actions = useLatest({
    onPress: (event: PointerEvent<HTMLElement>, itemId: string) => {
      if (!isBusy) onPress(event, itemId)
    },
    onActivate: (itemId: string) => {
      if (!isBusy) onOpen(itemId)
    },
    onFocus: (itemId: string) => {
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
        const next = findNeighbor(scene, itemId, step)
        const spot = next && findSpot(scene, next)
        if (spot) {
          revealBoard(spot)
          focusBook(next)
        }
      } else return
      event.preventDefault()
      // The same key press must not reach the listener for the book in the hand.
      event.stopPropagation()
    },
  })

  return {
    actions,
    focusedIds,
    /** A book that landed takes the focus only when no other object has it. */
    requestFocus: (itemId: string, when: 'always' | 'unless-elsewhere') => {
      setRequest({ itemId, isForced: when === 'always' })
    },
  }
}
