import type { BookcaseView } from 'art-library-client'
import { useRef, useState, type RefObject } from 'react'
import type { Engine } from './Engine.ts'
import { findBook } from './library.ts'

/** The focus of the keyboard in the mirror of the room. */
export function useFocus(engine: Engine | null, view: BookcaseView, world: RefObject<HTMLElement | null>, isFriendRoom = false) {
  /** The book of each row that had the focus last. The room of a friend has its own ones, and they go away with it. */
  const [ownStops, setOwnStops] = useState<Record<string, string>>({})
  const [friendStops, setFriendStops] = useState<Record<string, string>>({})
  const [tabStops, setTabStops] = isFriendRoom ? [friendStops, setFriendStops] : [ownStops, setOwnStops]
  if (!isFriendRoom && Object.keys(friendStops).length > 0) setFriendStops({})
  const lastFocused = useRef<string | null>(null)

  const focus = (selector: string) => {
    world.current?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })
  }
  const focusBook = (itemId: string) => {
    focus(`[data-item="${CSS.escape(itemId)}"]`)
  }
  return {
    tabStops,
    lastFocusedId: () => lastFocused.current,
    focusBook,
    /**
     * A book that landed takes the focus only when no other element has it.
     *
     * @param before the element that had the focus before the book moved. The book can take the focus from it.
     */
    offerFocus: (itemId: string, before?: Element | null) => {
      const { activeElement } = document
      if (activeElement === document.body || activeElement === world.current || activeElement === before) focusBook(itemId)
    },
    focusItem: (name: string) => {
      focus(`[data-object="${CSS.escape(name)}"]`)
    },
    focusRoom: () => {
      world.current?.focus({ preventScroll: true })
    },
    /** The shelves moved away from the book with the focus. The nearest book in the view gets it. */
    keepInView: () => {
      const itemId = document.activeElement?.getAttribute('data-item')
      const next = itemId ? engine?.nearestInView(itemId) : null
      if (next) focusBook(next)
    },
    onFocusBook: (itemId: string | null, isKeyboard: boolean) => {
      engine?.field.focus(isKeyboard ? itemId : null)
      if (itemId === null) return
      if (!isFriendRoom) lastFocused.current = itemId
      const row = findBook(view, itemId)?.row.id
      if (row !== undefined && tabStops[row] !== itemId) setTabStops({ ...tabStops, [row]: itemId })
      if (isKeyboard) engine?.reveal(itemId)
    },
  }
}
