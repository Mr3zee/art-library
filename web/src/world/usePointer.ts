import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useLatest } from '../useLatest.ts'
import type { Engine } from './Engine.ts'
import { PointerControl, type PointerActions } from './PointerControl.ts'

type State = Record<'isReading' | 'isDusterInHand' | 'isHeld' | 'hasTarget' | 'isAtDesk', boolean>
type Actions = Omit<PointerActions, keyof State>

/** Connects the pointer to the room. The control stays the same between two renders, also in the middle of a drag. */
export function usePointer(engine: Engine | null, world: RefObject<HTMLElement | null>, now: State, handlers: Actions): PointerControl | null {
  const actions = useLatest({ ...handlers })
  const state = useRef(now)
  useLayoutEffect(() => {
    state.current = now
  })
  const [pointer, setPointer] = useState<PointerControl | null>(null)
  useEffect(() => {
    if (!engine || !world.current) return
    const control = new PointerControl(engine, {
      ...actions,
      isReading: () => state.current.isReading,
      isDusterInHand: () => state.current.isDusterInHand,
      isHeld: () => state.current.isHeld,
      hasTarget: () => state.current.hasTarget,
      isAtDesk: () => state.current.isAtDesk,
    })
    setPointer(control)
    return control.attach(world.current)
  }, [engine, world, actions])
  const { isReading } = now
  useEffect(() => {
    if (isReading) pointer?.onLeave()
  }, [isReading, pointer])
  return pointer
}
