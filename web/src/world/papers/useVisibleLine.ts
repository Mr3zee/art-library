import { useLayoutEffect, type RefObject } from 'react'

/**
 * Scrolls a text on ruled lines until the line that the user works on is visible. The text stops on a whole line, also after that line closes. The
 * sizes change while the user writes, while a line opens, and with the window.
 *
 * @param selector finds the line of the user
 * @param key changes with the lines and with the choice of the line
 */
export function useVisibleLine(ref: RefObject<HTMLElement | null>, selector: string, key: string) {
  useLayoutEffect(() => {
    const { current } = ref
    if (!current) return
    const watched = current.querySelector(selector)
    const show = () => {
      const line = parseFloat(getComputedStyle(current).lineHeight)
      if (!watched) {
        current.scrollTop = Math.round(current.scrollTop / line) * line
        return
      }
      const top = current.getBoundingClientRect().top - current.scrollTop
      const { top: start, bottom: end } = watched.getBoundingClientRect()
      const least = end - top - current.clientHeight
      const most = start - top
      const wanted = Math.min(most, Math.max(least, current.scrollTop))
      current.scrollTop = Math.max(0, Math.ceil(wanted / line - 0.02) * line)
    }
    show()
    const observer = new ResizeObserver(show)
    observer.observe(current)
    if (watched) observer.observe(watched)
    return () => {
      observer.disconnect()
    }
  }, [ref, selector, key])
}
