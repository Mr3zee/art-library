import { useEffect, useRef } from 'react'
import { useLatest } from '../../useLatest.ts'
import type { PointerControl } from '../PointerControl.ts'

interface Manners {
  isVisiting: boolean
  isFriendRoom: boolean
  pointer: PointerControl | null
  focus: { focusBook: (itemId: string) => void; focusItem: (name: string) => void; focusRoom: () => void; forgetOwed: () => void }
  /** Puts away what is in front of the own room. */
  closeOwn: () => void
}

/** The reader leaves the own room as it is: things in front of it go back, and at home the same book has the focus again. */
export function useVisitManners({ isVisiting, isFriendRoom, pointer, focus, closeOwn }: Manners) {
  const last = useRef<{ book: string | null; item: string | null } | null>(null)
  const { begin, comeHome, arrive } = useLatest({
    begin: () => {
      focus.forgetOwed()
      const { activeElement } = document
      last.current = { book: activeElement?.getAttribute('data-item') ?? null, item: activeElement?.getAttribute('data-object') ?? null }
      pointer?.cancel()
      closeOwn()
      focus.focusRoom()
    },
    comeHome: () => {
      // A book of the friend that went back at the last moment never comes again.
      focus.forgetOwed()
      const { book, item } = last.current ?? {}
      last.current = null
      if (book) focus.focusBook(book)
      else if (item) focus.focusItem(item)
    },
    arrive: () => {
      focus.focusRoom()
    },
  })
  useEffect(() => {
    if (isVisiting) begin()
    else if (last.current) comeHome()
  }, [isVisiting, begin, comeHome])
  useEffect(() => {
    if (isFriendRoom) arrive()
  }, [isFriendRoom, arrive])
}
