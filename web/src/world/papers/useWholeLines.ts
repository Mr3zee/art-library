import { useEffect, useState, type RefObject } from 'react'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { useArrivedFonts } from '../useArrivedFonts.ts'

export interface WholeLines {
  /** Lines are out of sight above or below the visible ones. */
  isAbove: boolean
  isBelow: boolean
  /** Shows the next lines, or the first ones again after the end. */
  goOn: () => void
}

/**
 * A text on ruled lines that is longer than its paper. It slides by whole lines, so no line is cut in the middle. The text has
 * one empty line more at its end. While a pointer is down on it, it stands still: a button that slides away gets no click.
 *
 * @param key changes with the text, because a longer text doesn't change the size of its place
 */
export function useWholeLines(ref: RefObject<HTMLElement | null>, key: unknown): WholeLines {
  const [{ isAbove, isBelow }, setIsHidden] = useState({ isAbove: false, isBelow: false })
  const arrivedFonts = useArrivedFonts()
  useEffect(() => {
    const { current } = ref
    if (!current) return
    const read = () => {
      const line = parseFloat(getComputedStyle(current).lineHeight)
      const next = {
        isAbove: current.scrollTop > line / 2,
        isBelow: current.scrollHeight - line - current.clientHeight - current.scrollTop > line / 2,
      }
      setIsHidden((last) => (last.isAbove === next.isAbove && last.isBelow === next.isBelow ? last : next))
    }
    let isPressed = false
    let release = 0
    const settle = () => {
      if (isPressed) return
      const line = parseFloat(getComputedStyle(current).lineHeight)
      const whole = Math.round(current.scrollTop / line) * line
      if (Math.abs(whole - current.scrollTop) > 1) slide(current, whole)
    }
    const press = () => {
      cancelAnimationFrame(release)
      isPressed = true
      // Stops a slide that is on its way.
      current.scrollTo({ top: current.scrollTop, behavior: 'instant' })
    }
    const letGo = () => {
      if (!isPressed) return
      // The click comes after the release.
      release = requestAnimationFrame(() => {
        isPressed = false
        settle()
      })
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(current)
    for (const child of current.children) observer.observe(child)
    current.addEventListener('scroll', read)
    current.addEventListener('scrollend', settle)
    current.addEventListener('pointerdown', press)
    window.addEventListener('pointerup', letGo)
    window.addEventListener('pointercancel', letGo)
    return () => {
      observer.disconnect()
      current.removeEventListener('scroll', read)
      current.removeEventListener('scrollend', settle)
      current.removeEventListener('pointerdown', press)
      window.removeEventListener('pointerup', letGo)
      window.removeEventListener('pointercancel', letGo)
      cancelAnimationFrame(release)
    }
  }, [ref, key, arrivedFonts])
  return {
    isAbove,
    isBelow,
    goOn: () => {
      const { current } = ref
      if (!current) return
      const line = parseFloat(getComputedStyle(current).lineHeight)
      // The last visible line stays, so the reader finds the place again.
      const step = Math.max(1, Math.round(current.clientHeight / line) - 1) * line
      slide(current, isBelow ? Math.round(current.scrollTop / line) * line + step : 0)
    },
  }
}

function slide(element: HTMLElement, top: number) {
  element.scrollTo({ top, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
}

/** The words under a long text. */
export const moreWords = ({ isBelow }: WholeLines) => (isBelow ? 'More below' : 'Back to the top')
