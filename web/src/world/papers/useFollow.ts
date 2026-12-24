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
 * @returns tells the key of the line, before the change
 */
export function useFollow(list: RefObject<HTMLElement | null>, otherwise: () => HTMLElement | null) {
  const follow = useRef<string | null>(null)
  useEffect(() => {
    const { current: key } = follow
    if (key === null) return
    follow.current = null
    ;(buttonOf(list.current, key) ?? otherwise())?.focus({ preventScroll: true })
  })
  return useLatest({
    follow: (key: string) => {
      follow.current = key
    },
  }).follow
}
