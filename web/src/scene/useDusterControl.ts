import type { BookcaseViewModel } from 'art-library-client'
import { useRef, useState, type PointerEvent, type RefObject } from 'react'
import type { Rect } from './geometry.ts'
import { CART, locate, type Scene, type Scrolls, type Spot } from './rows.ts'

const DRAG_DISTANCE_PX = 40

interface DusterOptions {
  scene: Scene
  model: BookcaseViewModel
  /** The scroll position of the bookcase. */
  scroll: number
  getScrolls: () => Scrolls
  revealBoard: (spot: Spot) => void
  handle: RefObject<HTMLButtonElement | null>
  /** The books that had the focus last. The keyboard starts with the shelf of one of them. */
  focusedIds: Record<string, string>
  announce: (text: string) => void
}

/** Connects the duster to the shelves of the room. */
export function useDusterControl(options: DusterOptions) {
  const { scene, model, scroll, getScrolls, revealBoard, handle, focusedIds, announce } = options
  const { geometry, sections, tokens, view } = scene
  const [sweep, setSweep] = useState<{ number: number; rect: Rect } | null>(null)
  const press = useRef<{ x: number; y: number } | null>(null)

  const focusHandle = () => {
    requestAnimationFrame(() => handle.current?.focus({ preventScroll: true }))
  }

  const aim = (shelfId: string | undefined) => {
    const section = sections.find(({ row }) => row.id === shelfId)
    if (!section) return
    revealBoard({ area: 'bookcase', x: 0, y: (section.start + 1) * geometry.rowHeight - tokens['size.plank'] * geometry.mm })
    model.aimDuster(section.row.id)
  }

  const hang = () => {
    model.hangDuster()
    focusHandle()
  }

  const section = sections.find(({ row }) => row.id === view.dustedShelfId)
  const shelf = section && {
    id: section.row.id,
    name: section.row.name,
    left: geometry.opening.left + geometry.bayLeft(section.bay),
    top: geometry.opening.top + section.start * geometry.rowHeight - scroll,
    width: geometry.bayWidth,
    height: section.row.boards * geometry.rowHeight,
  }

  /** With the duster in the hand, a press selects a shelf, or hangs the duster on its hook. */
  const onRoomPress = (event: PointerEvent<HTMLElement>) => {
    if (!view.isDusterInHand || (event.target as Element).closest('.duster-tags')) return
    const hit = locate(scene, event.clientX, event.clientY, getScrolls())
    if (hit && hit.rowId !== CART) aim(hit.rowId)
    else hang()
  }

  return {
    shelf: shelf ?? null,
    sweep,
    hang,
    onRoomPress,
    /** The user can also drag the duster from its hook to a shelf. */
    onRoomRelease: (event: PointerEvent<HTMLElement>) => {
      const start = press.current
      press.current = null
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > DRAG_DISTANCE_PX) onRoomPress(event)
    },
    /** @param event `null` when the user has no pointer. The duster then goes to a shelf at once. */
    take: (event: PointerEvent | null) => {
      model.takeDuster()
      press.current = event && { x: event.clientX, y: event.clientY }
      if (event) return
      const recent = Object.values(focusedIds)
      const first = sections.find(({ row }) => row.books.some(({ book }) => recent.includes(book.itemId)))
      aim((first ?? sections[0])?.row.id)
    },
    aimNext: (step: 1 | -1) => {
      aim(sections[sections.findIndex(({ row }) => row.id === view.dustedShelfId) + step]?.row.id)
    },
    sort: (sort: string) => {
      if (shelf) {
        setSweep((last) => ({ number: (last?.number ?? 0) + 1, rect: { ...shelf, height: geometry.rowHeight } }))
        announce(`${shelf.name} is tidy.`)
      }
      model.tidyUp(sort)
      focusHandle()
    },
  }
}
