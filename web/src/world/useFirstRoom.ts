import { useEffect, useLayoutEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { useLatest } from '../useLatest.ts'
import type { Engine } from './Engine.ts'
import type { FigureName } from './figures/figurePlan.ts'
import type { RoomDescription } from './rooms/RoomDescription.ts'
import { ROOMS } from './rooms/rooms.ts'
import { loadRoom, type OwnRooms } from './useRooms.ts'

/**
 * The parts of the first choice (P-256, P-277), in their order:
 * - `waits`: the reader has no room, and another card is in front of them. The question comes after it. It is dark behind the desk.
 * - `asks`: the reader has no room, and the figures ask for the first one. It is dark behind the desk.
 * - `opens`: the server opened the room, and the shutter of the room comes down.
 * - `comes`: the shutter is down, and the room gets ready behind it.
 * - `leaves`: the reader sees the room, and the figures go to their place.
 */
export type FirstPhase = 'waits' | 'asks' | 'opens' | 'comes' | 'leaves'

export interface FirstRoom {
  phase: FirstPhase | null
  /** The room behind the desk is the one of the reader, so it can get its library. */
  hasRoom: boolean
  /** The question is in front of the reader, and the card can come to its edge. */
  isAsking: boolean
  onAsk: () => void
  /** The figures are at their place again. */
  onLeft: () => void
}

/**
 * A reader with a choice and without a room stays at the desk until the first room is open. With only one room to open, the app opens it, and nothing asks.
 *
 * @param isAway the reader visits a friend
 * @param hasOtherCard the card of a password link is up. It comes first.
 */
export function useFirstRoom({ opened, order }: OwnRooms, isAway: boolean, hasOtherCard: boolean): FirstRoom & { setPhase: (phase: FirstPhase | null) => void } {
  const [phase, setPhase] = useState<FirstPhase | null>(null)
  const [isAsking, setIsAsking] = useState(false)
  if (isAsking && phase !== 'asks') setIsAsking(false)
  // The session ended, or the reader visits a friend first.
  const isKnown = opened !== null && !isAway
  if (phase !== null && !isKnown) setPhase(null)
  else if (isKnown && (phase === null || phase === 'waits' || phase === 'asks')) {
    const next = hasOtherCard ? 'waits' : 'asks'
    if (opened.length > 0) {
      if (phase !== null) setPhase('opens')
    } else if (order.length > 1 && phase !== next) setPhase(next)
  }
  return { phase, hasRoom: phase === null || phase === 'comes' || phase === 'leaves', setPhase, isAsking, onAsk: () => { setIsAsking(true) }, onLeft: () => { setPhase(null) } }
}

/** Brings the first room behind its shutter. Without the 3D scene, the page shows it at once. */
export function useFirstArrival({ first: { phase, setPhase }, room, engine, hasScene, description, setDescription, isLampOn, onArrived }: {
  first: ReturnType<typeof useFirstRoom>
  /** The first room of the reader, or `null`. */
  room: FigureName | null
  engine: Engine | null
  hasScene: boolean
  description: RoomDescription
  setDescription: (description: RoomDescription) => void
  /** The lamp of the room is on when the reader sees it. */
  isLampOn: boolean
  /** The reader can use the room. */
  onArrived: () => void
}) {
  useLayoutEffect(() => {
    engine?.setNoRoom(phase === 'waits' || phase === 'asks' || phase === 'opens')
  }, [engine, phase])

  // The other room gets its shaders while the reader thinks, so the shutter is down for a short time only.
  const other = phase === 'asks' ? ROOMS.find(({ id }) => id !== description.id) : undefined
  useEffect(() => {
    if (!other || !engine) return
    let isOver = false
    void other.load().then(({ room: next }) => (isOver ? null : engine.prepareRoom(next)))
    return () => { isOver = true }
  }, [other, engine])

  const { open, arrive } = useLatest({
    open: () => {
      if (room === null) return
      const enter = async () => {
        const next = await loadRoom(room)
        if (engine && hasScene) {
          if (next && next.id !== description.id && (await engine.whenFree())) await engine.enterRoom(next)
          flushSync(() => { setPhase('comes') })
          await engine.settleHidden()
        } else if (next) setDescription(next)
      }
      if (engine?.cover && hasScene) engine.cover.hide(enter, () => { setPhase('leaves') }, { room, night: Number(!isLampOn) })
      else void enter().then(() => { setPhase(null) })
    },
    arrive: onArrived,
  })
  const isOpening = phase === 'opens'
  useEffect(() => {
    if (isOpening) open()
  }, [isOpening, open])
  const [last, setLast] = useState(phase)
  const [arrivals, setArrivals] = useState(0)
  if (last !== phase) {
    setLast(phase)
    if (phase === null && room !== null) setArrivals(arrivals + 1)
  }
  useEffect(() => {
    if (arrivals > 0) arrive()
  }, [arrivals, arrive])
}
