import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { useLatest } from '../../useLatest.ts'
import { tokens } from '../../design/design.ts'
import { planDesk } from '../deskPlan.ts'
import type { Engine } from '../Engine.ts'
import type { Framing } from '../framing.ts'
import { useLateScript } from '../lateScript.ts'
import type { RoomItem } from '../objects/RoomObject.ts'
import type { DeskControls } from '../useDesk.ts'
import type { FirstRoom } from '../useFirstRoom.ts'
import type { RoomsOnDesk } from './describeRooms.ts'
import { FIGURE_PLACE, type FigureName, figureStops, isSignAbove, placeOutside } from './figurePlan.ts'
import { figuresScript } from './figuresScript.ts'

const NONE: readonly FigureName[] = []
/** The time until the page asks again for the script of the figures. */
const AGAIN_MS = 3000

/** What the room does with the figures of the rooms. */
export interface FiguresControls {
  items: RoomItem[]
  /** A key of the keyboard at the figures. Returns `true` when the key did something */
  press: (key: string) => boolean
}

/** The figures of the rooms on the front desk. With only one room to choose, it loads nothing, builds nothing, and has no items. */
export function useFigures({ engine: engineNow, hasScene, desk, framing, rooms, first, onAsk }: {
  /** It is `null` for a moment while another room comes. The desk and its figures stay then. */
  engine: Engine | null
  hasScene: boolean
  desk: DeskControls
  framing: Framing
  rooms: RoomsOnDesk
  first: Pick<FirstRoom, 'phase' | 'isAsking' | 'onAsk' | 'onLeft'>
  /** The figures ask for the first room. */
  onAsk: () => void
}): FiguresControls {
  const [kept, setKept] = useState(engineNow)
  if (engineNow !== null && engineNow !== kept) setKept(engineNow)
  const engine = hasScene ? (engineNow ?? kept) : null
  const { isAtRooms, view, isPasswordSet } = desk
  // After a sign-out, nobody has rooms. The figures and the sign stay until the next reader, so nothing disappears in front of the reader.
  const [order, setOrder] = useState(rooms.order)
  if (rooms.opened !== null && rooms.order !== order) setOrder(rooms.order)
  const opened = rooms.opened ?? NONE
  const isFirst = first.phase !== null && first.phase !== 'leaves'
  const hasChoice = order.length > 1
  const script = useLateScript(figuresScript)
  const module = script.phase === 'ready' ? script.module : null
  const side = useMemo(() => (engine && module && hasChoice ? new module.RoomsSide(engine) : null), [engine, module, hasChoice])
  const [here, setHere] = useState<typeof side>(null)
  const { isAsking } = first
  const listener = useLatest({ onOrder: rooms.reorder, onAsk, onAsked: first.onAsk, onLeft: first.onLeft })
  useLayoutEffect(() => {
    if (!engine || !side) return
    const remove = engine.addExtra('rooms', side)
    const leave = side.join({
      onHere: () => { setHere(side) },
      onAsk: () => {
        listener.onAsked()
        listener.onAsk()
      },
      onLeft: () => { listener.onLeft() },
      onOrder: (next) => { listener.onOrder(next) },
    })
    return () => {
      leave()
      remove()
    }
  }, [engine, side, listener])
  // The figures first learn that they leave. Then the stops of their usual place don't take the reader along.
  useLayoutEffect(() => {
    side?.update({ isAtRooms, order, opened, isFirst, isPasswordSet })
  }, [side, isAtRooms, order, opened, isFirst, isPasswordSet])
  const { width, height } = framing
  useLayoutEffect(() => {
    const window = { width, plan: planDesk(framing, tokens) }
    side?.setStops(figureStops(window, order.length, isFirst ? 0 : FIGURE_PLACE.x), isSignAbove(window), placeOutside(window, order.length))
    // Only the size of the window changes the stops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [side, width, height, order.length, isFirst])
  // Without the 3D scene, the question comes with its list.
  const hasList = engine === null && module !== null && first.phase === 'asks'
  useEffect(() => {
    if (hasList) listener.onAsk()
  }, [hasList, listener])
  // A reader without a room can do nothing else, so the page tries it again by itself.
  const isMissing = first.phase === 'asks' && script.phase === 'failed'
  useEffect(() => {
    if (!isMissing) return
    const timer = setTimeout(() => { figuresScript.load() }, AGAIN_MS)
    return () => { clearTimeout(timer) }
  }, [isMissing])
  // The script didn't load. The next look at the desk tries it again.
  useEffect(() => {
    if (hasChoice && view === 'desk' && figuresScript.read().phase === 'failed') figuresScript.load()
  }, [hasChoice, view])

  const isThere = hasChoice && rooms.opened !== null && (first.phase === null ? engine === null || (side !== null && here === side) : first.phase === 'asks' && (engine === null || isAsking))
  return {
    items: isThere ? (module?.describeRooms(side, desk, rooms, first.phase !== null) ?? []) : [],
    press: (key) => (key === 'ArrowLeft' || key === 'ArrowRight') && (side?.goBy(key === 'ArrowRight' ? 1 : -1) ?? false),
  }
}
