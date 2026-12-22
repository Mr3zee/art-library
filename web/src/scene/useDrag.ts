import type { BookcaseViewModel } from 'art-library-client'
import { useMotionValue } from 'motion/react'
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useLatest } from '../useLatest.ts'
import { findSpot, locate, toScreen, type Scene, type Scrolls } from './rows.ts'

const DRAG_DISTANCE_PX = 6
const LONG_PRESS_MS = 260
const EDGE_PX = 54
const EDGE_SPEED_PX = 9

interface Press {
  itemId: string
  pointerId: number
  isTouch: boolean
  startX: number
  startY: number
  isDragging: boolean
  /** From the pointer to the lower left corner of the spine. */
  gripX: number
  gripY: number
  /** Half of the thickness of the book in pixels. */
  half: number
  timer: ReturnType<typeof setTimeout> | undefined
}

interface DragOptions {
  scene: Scene
  model: BookcaseViewModel
  getScrolls: () => Scrolls
  scrollBookcase: (distance: number) => void
  onClick: (itemId: string) => void
  onLift: (itemId: string) => void
}

/** Turns the pointer into the actions of the view model. A press without a move is a click. */
export function useDrag({ scene, model, getScrolls, scrollBookcase, onClick, onLift }: DragOptions) {
  const gripX = useMotionValue(0)
  const gripY = useMotionValue(0)
  const press = useRef<Press | null>(null)
  const pointer = useRef({ x: 0, y: 0 })
  const [isDragging, setIsDragging] = useState(false)

  const aim = () => {
    const current = press.current
    if (!current) return
    const { x, y } = pointer.current
    gripX.set(x + current.gripX)
    gripY.set(y + current.gripY)
    const hit = locate(scene, x + current.gripX + current.half, y, getScrolls())
    if (hit) model.carryOver(hit.rowId, hit.board, hit.offsetMm)
    else model.carryAway()
  }

  const lift = (current: Press) => {
    const spot = findSpot(scene, current.itemId)
    if (!spot) return
    const place = toScreen(scene, spot, getScrolls())
    current.isDragging = true
    current.gripX = place.x - current.startX
    current.gripY = place.y - current.startY
    current.half = (spot.placed.book.thicknessMm * scene.geometry.mm) / 2
    gripX.jump(place.x)
    gripY.jump(place.y)
    onLift(current.itemId)
    model.pickUp(current.itemId)
    setIsDragging(true)
    aim()
  }

  const end = () => {
    clearTimeout(press.current?.timer)
    press.current = null
    setIsDragging(false)
  }

  const move = (event: PointerEvent) => {
    const current = press.current
    if (current?.pointerId !== event.pointerId) return
    // The release was outside of the window.
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      cancel()
      return
    }
    pointer.current = { x: event.clientX, y: event.clientY }
    if (current.isDragging) {
      aim()
      return
    }
    if (Math.hypot(event.clientX - current.startX, event.clientY - current.startY) <= DRAG_DISTANCE_PX) return
    // A finger that moves at once scrolls. It lifts a book only with a long press.
    if (current.isTouch) end()
    else lift(current)
  }

  /** Ends the press without a click. A book in the hand goes back. */
  const cancel = () => {
    if (press.current?.isDragging) model.putBack()
    end()
  }

  const openMenu = (event: Event) => {
    // A long press with a finger also asks for the menu.
    if (press.current?.isTouch) event.preventDefault()
    else cancel()
  }

  const release = (event: PointerEvent) => {
    const current = press.current
    if (current?.pointerId !== event.pointerId) return
    if (event.type === 'pointercancel') {
      cancel()
      return
    }
    end()
    if (current.isDragging) model.drop()
    else onClick(current.itemId)
  }

  // Near the top and the bottom of the bookcase, the boards scroll under the book.
  const scrollAtEdge = () => {
    const { opening } = scene.geometry
    const { x, y } = pointer.current
    if (x > opening.left + opening.width) return
    const speed =
      y < opening.top + EDGE_PX ? -EDGE_SPEED_PX : y > opening.top + opening.height - EDGE_PX ? EDGE_SPEED_PX : 0
    if (speed === 0) return
    const before = getScrolls().bookcase
    scrollBookcase(speed)
    if (getScrolls().bookcase !== before) aim()
  }

  const {
    move: onMove,
    release: onRelease,
    scrollAtEdge: onFrame,
    cancel: onCancel,
    openMenu: onMenu,
  } = useLatest({ move, release, scrollAtEdge, cancel, openMenu })

  useEffect(() => {
    // A browser can't change `touch-action` during a touch, so only this stops the scroll.
    const onTouchMove = (event: TouchEvent) => {
      if (press.current?.isDragging) event.preventDefault()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onRelease)
    window.addEventListener('pointercancel', onRelease)
    window.addEventListener('blur', onCancel)
    window.addEventListener('contextmenu', onMenu)
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onRelease)
      window.removeEventListener('pointercancel', onRelease)
      window.removeEventListener('blur', onCancel)
      window.removeEventListener('contextmenu', onMenu)
      window.removeEventListener('touchmove', onTouchMove)
    }
  }, [onMove, onRelease, onCancel, onMenu])

  useEffect(() => {
    if (!isDragging) return
    let frame = requestAnimationFrame(function tick() {
      onFrame()
      frame = requestAnimationFrame(tick)
    })
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [isDragging, onFrame])

  const startPress = (event: ReactPointerEvent<HTMLElement>, itemId: string) => {
    // On a Mac, a click with Control opens the menu.
    if (event.button !== 0 || event.ctrlKey || press.current) return
    const current: Press = {
      itemId,
      pointerId: event.pointerId,
      isTouch: event.pointerType === 'touch',
      startX: event.clientX,
      startY: event.clientY,
      isDragging: false,
      gripX: 0,
      gripY: 0,
      half: 0,
      timer: undefined,
    }
    pointer.current = { x: event.clientX, y: event.clientY }
    press.current = current
    if (current.isTouch) {
      current.timer = setTimeout(() => {
        if (press.current === current && !current.isDragging) lift(current)
      }, LONG_PRESS_MS)
    }
  }

  return { grip: { x: gripX, y: gripY }, isDragging, startPress, cancelDrag: cancel }
}
