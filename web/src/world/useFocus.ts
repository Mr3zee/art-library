import type { BookcaseView } from 'art-library-client'
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Engine } from './Engine.ts'
import { findBook } from './library.ts'

/** The focus of the keyboard in the mirror of the room. */
export function useFocus(engine: Engine | null, view: BookcaseView, world: RefObject<HTMLElement | null>) {
  /** The book of each row that had the focus last. */
  const [tabStops, setTabStops] = useState<Record<string, string>>({})
  const lastFocused = useRef<string | null>(null)
  /** An element that gets the focus as soon as it is in the mirror and the mirror is active. */
  const next = useRef<{ selector: string; before: Element | null } | null>(null)

  const focus = (selector: string) => {
    world.current?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })
  }
  const focusBook = (itemId: string) => {
    focus(`[data-item="${CSS.escape(itemId)}"]`)
  }
  /** The user can already be in a label or on the slip. Then the focus stays there. */
  const isFree = (before?: Element | null) => {
    const { activeElement } = document
    return activeElement === null || activeElement === document.body || activeElement === world.current || activeElement === before || activeElement.closest('[inert]') !== null
  }
  const focusNext = () => {
    if (!next.current) return
    const { selector, before } = next.current
    if (isFree(before)) {
      const element = world.current?.querySelector(selector)
      if (!element || element.closest('[inert]')) return
      focus(selector)
    }
    next.current = null
  }
  // A render makes the mirror active or adds an item to it. The browser can draw some frames before that.
  useLayoutEffect(focusNext)
  const focusWhenReady = (selector: string, before: Element | null) => {
    next.current = { selector, before }
    focusNext()
  }
  return {
    tabStops,
    lastFocusedId: () => lastFocused.current,
    focusBook,
    /** A book that landed takes the focus only when no other element has it. */
    offerFocus: (itemId: string) => {
      if (isFree()) focusBook(itemId)
    },
    /**
     * The book of the reader is back, but its item can be inactive until the next render.
     *
     * @param before the element that had the focus before the book moved. The book can take the focus from it.
     */
    returnFocus: (itemId: string, before: Element | null) => {
      focusWhenReady(`[data-item="${CSS.escape(itemId)}"]`, before)
    },
    /** The item can come with a later render, or the mirror is active only then. The focus stays where the user puts it until then. */
    focusNewItem: (name: string) => {
      focusWhenReady(`[data-object="${CSS.escape(name)}"]`, document.activeElement)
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
      const nearest = itemId ? engine?.nearestInView(itemId) : null
      if (nearest) focusBook(nearest)
    },
    onFocusBook: (itemId: string | null, isKeyboard: boolean) => {
      engine?.field.focus(isKeyboard ? itemId : null)
      if (itemId === null) return
      lastFocused.current = itemId
      const row = findBook(view, itemId)?.row.id
      if (row !== undefined && tabStops[row] !== itemId) setTabStops({ ...tabStops, [row]: itemId })
      if (isKeyboard) engine?.reveal(itemId)
    },
  }
}
