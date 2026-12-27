import type { BookcaseView } from 'art-library-client'
import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Engine } from './Engine.ts'
import { isMovingWithKeyboard } from './keyboard.ts'
import { findBook } from './library.ts'

/** The focus of the keyboard in the mirror of the room. */
export function useFocus(engine: Engine | null, view: BookcaseView, world: RefObject<HTMLElement | null>, isFriendRoom = false) {
  /** The book of each row that had the focus last. The room of a friend has its own ones, and they go away with it. */
  const [ownStops, setOwnStops] = useState<Record<string, string>>({})
  const [friendStops, setFriendStops] = useState<Record<string, string>>({})
  const [tabStops, setTabStops] = isFriendRoom ? [friendStops, setFriendStops] : [ownStops, setOwnStops]
  if (!isFriendRoom && Object.keys(friendStops).length > 0) setFriendStops({})
  const lastFocused = useRef<string | null>(null)

  /** The object that gets the focus back with the next render, see `giveBack`. */
  const owed = useRef<{ selector: string; canTake: ((active: Element | null) => boolean) | null } | null>(null)
  /** The press that goes on now closed a paper. The browser would then take the focus away from the object of this paper. */
  const isClosingPress = useRef(false)
  useEffect(() => {
    const onPointerDown = () => {
      isClosingPress.current = false
    }
    const onMouseDown = (event: MouseEvent) => {
      if (isClosingPress.current) event.preventDefault()
      isClosingPress.current = false
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('mousedown', onMouseDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('mousedown', onMouseDown)
    }
  }, [])

  const focus = (selector: string) => {
    world.current?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })
  }
  /** Nothing that the user can use has the focus. A paper on its way back is inert, and some browsers leave the focus there for a moment. */
  const isNowhere = (active: Element | null) => active === null || active === document.body || active === world.current || active.closest('[inert]') !== null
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
    /**
     * A paper closed, and its object gets the focus back in the render that closes the paper. A later frame is too late: the next
     * key goes to nothing, and a form that opened in between loses the focus.
     */
    giveBack: (name: string) => {
      owed.current = { selector: `[data-object="${CSS.escape(name)}"]`, canTake: null }
    },
    /** The same for a book that landed. It takes the focus only from `before` or when nothing has it. */
    giveBackToBook: (itemId: string, before: Element | null) => {
      owed.current = { selector: `[data-item="${CSS.escape(itemId)}"]`, canTake: (active) => isNowhere(active) || active === before }
    },
    /** Gives the focus back. `World` calls it after each render, before the browser draws. */
    settle: () => {
      const { current } = owed
      if (!current) return
      owed.current = null
      const { activeElement } = document
      if (current.canTake && !current.canTake(activeElement)) return
      const element = world.current?.querySelector<HTMLElement>(current.selector)
      element?.focus({ preventScroll: true })
      // The object can come with a later render. Until then, the user can take the focus to another place.
      isClosingPress.current = true
      if (!element || document.activeElement !== element) owed.current = { ...current, canTake: current.canTake ?? isNowhere }
    },
    /** The object of the paper isn't in the room anymore. */
    forgetOwed: () => {
      owed.current = null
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
    onFocusBook: (itemId: string | null, isShown: boolean) => {
      engine?.field.focus(isMovingWithKeyboard() ? itemId : null)
      if (itemId === null) return
      if (!isFriendRoom) lastFocused.current = itemId
      const row = findBook(view, itemId)?.row.id
      if (row !== undefined && tabStops[row] !== itemId) setTabStops({ ...tabStops, [row]: itemId })
      // Also for a screen reader, which moves the focus without a key.
      if (isShown) engine?.reveal(itemId)
    },
  }
}
