import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Engine } from '../Engine.ts'
import { isHolding, library } from './hold.ts'
import { MatchFire } from './MatchFire.ts'

/**
 * - `load`: the scripts load. The page starts with it.
 * - `room`: the real room is under the first picture, and the library loads.
 * - `lit`, `desk`, `dark`: the end for a signed-in reader, for the front desk, and for a room whose lamp stays off.
 * - `list`: there is no 3D room.
 */
type Phase = 'room' | 'lit' | 'desk' | 'dark' | 'list'

/** The longest animation after the end. */
const END_MS = 1500

const findRoot = () => document.getElementById('first')

/** @returns `isWaiting`: the library and the session wait, because the room isn't on the screen yet */
export function useFirstPicture(canDraw: boolean) {
  const [isHeld, setIsHeld] = useState(isHolding)
  // Behind the shutter, the camera can go to the desk at once. In the other two, the reader sees how it goes.
  const [isCovered, setIsCovered] = useState(() => canDraw && !!findRoot() && !findRoot()?.classList.contains('first-b'))
  useEffect(() => {
    void library.then(() => {
      setIsHeld(false)
    })
  }, [])
  return {
    isWaiting: isHeld || isCovered,
    uncover: useCallback(() => {
      setIsCovered(false)
    }, []),
  }
}

interface Handover {
  engine: Engine | null
  canDraw: boolean
  isShown: boolean
  isReady: boolean
  isLampOn: boolean
  isOut: boolean
  isFailed: boolean
}

/** Tells the first picture in the page what the room does, and takes it away at the end. */
export function useHandover({ engine, canDraw, isShown, isReady, isLampOn, isOut, isFailed }: Handover) {
  const fire = useRef<MatchFire | null>(null)
  const end: Phase | null = !canDraw ? 'list' : !isShown ? null : isOut ? 'desk' : isFailed ? 'dark' : isReady ? (isLampOn ? 'lit' : 'dark') : null
  const phase = end ?? (isShown ? 'room' : null)

  useLayoutEffect(() => {
    const root = findRoot()
    if (!engine || !root) return
    engine.showEmptyShelves(true)
    if (!root.classList.contains('first-c')) return
    const match = new MatchFire(engine, root)
    fire.current = match
    return () => {
      match.dispose()
      fire.current = null
    }
  }, [engine])

  useLayoutEffect(() => {
    const root = findRoot()
    if (root && phase) root.dataset['phase'] = phase
  }, [phase])

  const hasEnd = end !== null
  useEffect(() => {
    const root = findRoot()
    if (!hasEnd || !root) return
    fire.current?.blowOut()
    if (end === 'lit' && fire.current) engine?.objects.lamp.pullCord()
    const timer = setTimeout(() => {
      root.remove()
    }, END_MS)
    return () => {
      clearTimeout(timer)
    }
    // The first end is the only one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasEnd])
}
