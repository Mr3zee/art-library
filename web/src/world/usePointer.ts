import { useCallback, useEffect, useRef } from 'react'
import { useLatest } from '../useLatest.ts'
import type { Engine, Hit } from './Engine.ts'
import type { Layout } from './layout.ts'

const CLICK_PX = 6
const LINE_PX = 18

interface PointerOptions {
  engine: Engine | null
  layout: Layout
  /** A book is in front of the reader. */
  isReading: boolean
  onOpen: (itemId: string) => void
  onClose: () => void
}

/** Turns the pointer into actions of the room. A move costs one ray for each frame. */
export function usePointer({ engine, layout, isReading, onOpen, onClose }: PointerOptions) {
  const press = useRef<{ id: number; x: number; y: number; lastY: number; isTouch: boolean; isScrolling: boolean; hit: Hit | null } | null>(null)
  const last = useRef({ x: 0, y: 0 })
  const frame = useRef(0)

  const pick = (x: number, y: number) => engine?.pick(x / layout.width, y / layout.height) ?? null
  const areaAt = (x: number) => (x / layout.scale > layout.bookcase.right + (layout.cart.left - layout.bookcase.right) / 2 ? 'cart' : 'bookcase')

  const { hover, onMove, onDown, onUp, onLeave, onWheel } = useLatest({
    hover: () => {
      frame.current = 0
      const hit = isReading ? null : pick(last.current.x, last.current.y)
      engine?.hover(hit)
      document.body.style.cursor = hit ? 'pointer' : ''
    },
    onMove: (event: PointerEvent) => {
      last.current = { x: event.clientX, y: event.clientY }
      const current = press.current
      if (current?.id === event.pointerId && current.isTouch) {
        if (Math.abs(event.clientY - current.y) > CLICK_PX) current.isScrolling = true
        if (current.isScrolling && !isReading) {
          engine?.scrollers[areaAt(current.x)].scrollBy((current.lastY - event.clientY) / layout.scale)
        }
        current.lastY = event.clientY
        return
      }
      if (event.pointerType === 'mouse' && frame.current === 0) frame.current = requestAnimationFrame(hover)
    },
    onDown: (event: PointerEvent) => {
      if (event.button !== 0 || event.ctrlKey || (event.target as Element).closest('.page')) return
      if (isReading) {
        onClose()
        return
      }
      const { clientX: x, clientY: y } = event
      press.current = { id: event.pointerId, x, y, lastY: y, isTouch: event.pointerType === 'touch', isScrolling: false, hit: pick(x, y) }
    },
    onUp: (event: PointerEvent) => {
      const current = press.current
      if (current?.id !== event.pointerId) return
      press.current = null
      const isMoved = Math.hypot(event.clientX - current.x, event.clientY - current.y) > CLICK_PX
      if (event.type === 'pointercancel' || isMoved || current.isScrolling || !current.hit) return
      if (current.hit.kind === 'book') onOpen(current.hit.place.book.itemId)
      else current.hit.hotspot.onPress()
    },
    onLeave: () => {
      cancelAnimationFrame(frame.current)
      frame.current = 0
      engine?.hover(null)
      document.body.style.cursor = ''
    },
    onWheel: (event: WheelEvent) => {
      if ((event.target as Element).closest('.page')) return
      // The browser must not scroll or zoom the page. A pinch has the key Control.
      if (event.ctrlKey) return
      event.preventDefault()
      if (isReading) return
      const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * LINE_PX : event.deltaY
      engine?.scrollers[areaAt(event.clientX)].scrollBy(pixels / layout.scale)
    },
  })

  // The book under the pointer changes when the reader takes a book or puts it back.
  useEffect(() => {
    if (isReading) onLeave()
  }, [isReading, onLeave])

  return useCallback(
    (element: HTMLElement | null) => {
      if (!element) return
      element.addEventListener('pointermove', onMove)
      element.addEventListener('pointerdown', onDown)
      element.addEventListener('pointerup', onUp)
      element.addEventListener('pointercancel', onUp)
      element.addEventListener('pointerleave', onLeave)
      element.addEventListener('wheel', onWheel, { passive: false })
      return () => {
        element.removeEventListener('pointermove', onMove)
        element.removeEventListener('pointerdown', onDown)
        element.removeEventListener('pointerup', onUp)
        element.removeEventListener('pointercancel', onUp)
        element.removeEventListener('pointerleave', onLeave)
        element.removeEventListener('wheel', onWheel)
      }
    },
    [onMove, onDown, onUp, onLeave, onWheel],
  )
}
