import type { BookcaseView, BookcaseViewModel } from 'art-library-client'
import { useEffect } from 'react'
import { useLatest } from '../useLatest.ts'

interface RoomKeysOptions {
  view: BookcaseView
  model: BookcaseViewModel
  isReading: boolean
  isDragging: boolean
  onCloseBook: () => void
  onCancelDrag: () => void
  onHangDuster: () => void
}

/**
 * The keys that work in the whole room: Escape, and the keys for the book in the hand. The listener is on
 * the window, because the focus is on the body when the element with the focus goes away.
 */
export function useRoomKeys(options: RoomKeysOptions) {
  const { view, model, isReading, isDragging } = options

  const escape = (): boolean => {
    if (isReading) options.onCloseBook()
    else if (view.heldItemId) {
      options.onCancelDrag()
      model.putBack()
    } else if (view.isDusterInHand) options.onHangDuster()
    else return false
    return true
  }

  const carry = (key: string): boolean => {
    if (!view.heldItemId || isDragging) return false
    if (key === 'ArrowLeft') model.carryLeft()
    else if (key === 'ArrowRight') model.carryRight()
    else if (key === 'ArrowUp') model.carryUp()
    else if (key === 'ArrowDown') model.carryDown()
    else if (key === 'Enter' || key === ' ') model.drop()
    // The focus stays in the room until the book has a place.
    else return key === 'Tab'
    return true
  }

  const { onKeyDown } = useLatest({
    onKeyDown: (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape' ? escape() : carry(event.key)) event.preventDefault()
    },
  })

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onKeyDown])
}
