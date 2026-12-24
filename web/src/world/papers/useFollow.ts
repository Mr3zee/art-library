import { useEffect, useRef, type RefObject } from 'react'
import { useLatest } from '../../useLatest.ts'

/** The button of a line that is on the paper. */
export function buttonOf(list: HTMLElement | null, key: string): HTMLElement | null {
  return list?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]:not([data-state="leaving"], [inert]) button`) ?? null
}

/**
 * The focus goes with the line that the user changes, because the line has other buttons then.
 *
 * @param otherwise takes the focus when the line isn't there
 * @returns tells the key of the line, before the change. With `isChanging`, the focus waits until the line has its other button.
 */
export function useFollow(list: RefObject<HTMLElement | null>, otherwise: () => HTMLElement | null) {
  const follow = useRef<{ key: string; old: HTMLElement | null } | null>(null)
  useEffect(() => {
    const { current } = follow
    if (!current) return
    const button = buttonOf(list.current, current.key)
    if (button && button === current.old) return
    follow.current = null
    ;(button ?? otherwise())?.focus({ preventScroll: true })
  })
  return useLatest({
    follow: (key: string, isChanging = false) => {
      follow.current = { key, old: isChanging ? buttonOf(list.current, key) : null }
    },
  }).follow
}
