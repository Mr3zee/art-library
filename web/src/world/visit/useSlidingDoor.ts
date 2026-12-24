import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Engine } from '../Engine.ts'
import type { Framing } from '../framing.ts'
import type { ButtonItem } from '../objects/RoomObject.ts'
import { planDoor } from './doorPlan.ts'
import { loadedText } from './friendRoom.ts'
import { isSameGoal } from './passage.ts'
import { SlidingDoor } from './SlidingDoor.ts'
import type { Visit } from './useVisit.ts'

/** The door for the engine. It is built at the first visit, and it stays outside of the window between two visits. */
export function useSlidingDoor(engine: Engine | null, framing: Framing, visit: Visit): SlidingDoor | null {
  const { isActive, goal, isFast, onPlace, isWaiting, refusal } = visit
  const [wasActive, setWasActive] = useState(false)
  if (isActive && !wasActive) setWasActive(true)
  const door = useMemo(() => (engine && wasActive ? new SlidingDoor(engine) : null), [engine, wasActive])
  useLayoutEffect(() => {
    if (!engine || !door) return
    const remove = engine.addExtra('door', door)
    void door.prepare()
    return remove
  }, [engine, door])

  const { width, height } = framing
  useLayoutEffect(() => {
    door?.setPlan(planDoor(framing))
    // Only the size of the window changes the plan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [door, width, height])
  const last = useRef<{ door: SlidingDoor; goal: Visit['goal'] } | null>(null)
  useEffect(() => {
    if (!door) return
    door.listenToPlace(onPlace)
    if (last.current?.door === door && isSameGoal(last.current.goal, goal)) return
    // A new engine starts in the middle of a visit after the graphics card lost its data.
    const isInstant = last.current !== null && last.current.door !== door
    last.current = { door, goal }
    door.goTo(goal, isFast, isInstant)
  }, [door, goal, isFast, onPlace])
  useEffect(() => {
    door?.setBolt(isWaiting || refusal !== null)
  }, [door, isWaiting, refusal])
  useEffect(() => {
    door?.setNote(refusal !== null)
  }, [door, refusal])
  // Without the 3D scene, nothing is in the way.
  useEffect(() => {
    if (!engine) onPlace(goal.kind === 'ajar' ? 'open' : goal.kind)
  }, [engine, goal.kind, onPlace])
  return door
}

/** The mirror has this item under another name. */
export const POINTER_ONLY = 'door-edge'

/** What the reader can use at the door. */
export function describeDoor(door: SlidingDoor | null, visit: Visit): ButtonItem[] {
  const { isActive, canEnter, isBlocked, isFriendRoom, refusal, goHome, enter } = visit
  if (!isActive || visit.visit.phase === 'HOME') return []
  const items: ButtonItem[] = []
  if (canEnter) {
    items.push({ role: 'button', name: 'door-gap', label: `Go in now. ${loadedText(visit.visit) ?? ''} are there.`, hotspot: () => door?.gap ?? null, use: enter })
  }
  // The note on the door has the way home then.
  if (refusal) return items
  const home: ButtonItem = {
    role: 'button',
    name: 'door-handle',
    label: 'Go home',
    hotspot: () => door?.handle ?? null,
    use: goHome,
    grab: (start) => ({
      move: ({ x }) => {
        if (isFriendRoom && !isBlocked) door?.pull(x - start.x)
      },
      end: (_, isClick) => {
        const isFar = door?.release() ?? false
        if (isFar || isClick) goHome()
      },
      cancel: () => {
        door?.release()
      },
    }),
  }
  items.push(home)
  // The complete edge works, and the mirror has it one time.
  if (isFriendRoom) items.push({ ...home, name: POINTER_ONLY, hotspot: () => door?.edge ?? null })
  return items
}
