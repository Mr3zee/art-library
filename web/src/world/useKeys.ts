import { useEffect } from 'react'
import { useLatest } from '../useLatest.ts'

/** The keys that lift, drop, open, or switch something. A key that stays down does it only one time. */
const ONE_TIME_KEYS = new Set(['Enter', ' ', 'm', 'r', 'R'])

/**
 * The keys that work in the whole room. The focus is on the body when the element with the focus goes away.
 *
 * @param onKey gets `isShifted` only outside of a text field, where Shift with an arrow key marks the text. It returns `true` when the key did something
 */
export function useKeys(onKey: (key: string, isShifted: boolean) => boolean) {
  const { onKeyDown } = useLatest({
    onKeyDown: (event: KeyboardEvent) => {
      if (!event.defaultPrevented && !hasModifier(event) && onKey(event.key, event.shiftKey && !isText(event.target))) event.preventDefault()
    },
  })
  useEffect(() => {
    window.addEventListener('keydown', ignoreRepeat, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', ignoreRepeat, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onKeyDown])
}

/** With a modifier, the key is for the browser, which loads the page again for example. */
export const isTurnKey = (event: Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey'>): boolean => event.key.toLowerCase() === 'r' && !hasModifier(event)

function hasModifier({ altKey, ctrlKey, metaKey }: Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey'>): boolean {
  return altKey || ctrlKey || metaKey
}

/** It listens before all elements of the page, so also the buttons don't get a repeated click. */
function ignoreRepeat(event: KeyboardEvent) {
  if (!event.repeat || !ONE_TIME_KEYS.has(event.key) || isText(event.target)) return
  event.preventDefault()
  event.stopPropagation()
}

function isText(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'))
}
