import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLatest } from '../../useLatest.ts'
import type { Engine } from '../Engine.ts'
import { FirstLight } from './FirstLight.ts'
import { isHolding, library } from './hold.ts'

/**
 * - `load`: the scripts load. The page starts with it.
 * - `room`: the real room is under the first picture, and the library loads.
 * - `lit`, `desk`, `dark`: the end for a signed-in reader, for the front desk, and for a room whose lamp stays off.
 * - `list`: there is no 3D room.
 */
type Phase = 'room' | 'lit' | 'desk' | 'dark' | 'list'

/** The longest animation after the end. */
const END_MS = 1600
/** The first picture is almost gone after this time, and the camera can move. */
const CLEAR_MS = 350

const findRoot = () => document.getElementById('first')
/** The shutter hides the room, so the camera and the books don't wait there. */
const isShutter = (root: HTMLElement | null) => root?.classList.contains('first-b') === true

/** @returns `isWaiting`: the library and the session wait, for `?hold` or because the first picture is over the room */
export function useFirstPicture(canDraw: boolean) {
  const [isHeld, setIsHeld] = useState(isHolding)
  const [isCovered, setIsCovered] = useState(() => canDraw && !!findRoot() && !isShutter(findRoot()))
  useEffect(() => {
    void library.then(() => {
      setIsHeld(false)
    })
  }, [])
  return {
    isHeld,
    isDeskWaiting: isHeld || isCovered,
    uncover: useCallback(() => {
      setTimeout(() => {
        setIsCovered(false)
      }, CLEAR_MS)
    }, []),
  }
}

interface Handover {
  engine: Engine | null
  canDraw: boolean
  isShown: boolean
  /** The library is there, and the room can show it. */
  isLoaded: boolean
  isLampOn: boolean
  isOut: boolean
  isFailed: boolean
}

/**
 * Tells the first picture in the page what the room does, and takes it away at the end.
 *
 * @returns `true` when the books can come to the shelves. Without a first picture, they can always come.
 */
export function useHandover({ engine, canDraw, isShown, isLoaded, isLampOn, isOut, isFailed }: Handover): boolean {
  const [isDark, setIsDark] = useState(() => !canDraw || !findRoot() || isShutter(findRoot()))
  const light = useRef<FirstLight | null>(null)
  const end: Phase | null = !canDraw ? 'list' : !isShown ? null : isOut ? 'desk' : isFailed ? 'dark' : isLoaded ? (isLampOn ? 'lit' : 'dark') : null
  const phase = end ?? (isShown ? 'room' : null)

  useLayoutEffect(() => {
    const root = findRoot()
    if (!engine || !root) return
    engine.showEmptyShelves(true)
    if (isShutter(root)) return
    const first = new FirstLight(engine, root)
    light.current = first
    return () => {
      first.dispose()
      light.current = null
    }
  }, [engine])

  useLayoutEffect(() => {
    const root = findRoot()
    if (root && phase) root.dataset['phase'] = phase
  }, [phase])

  const { finish } = useLatest({
    finish: (root: HTMLElement) => {
      const lamp = engine?.objects.lamp
      // The books come only when the library is there. Another end has no books.
      if (!light.current || !isLoaded || isOut) {
        light.current?.finish(null)
        setIsDark(true)
        return
      }
      const hasMatch = root.classList.contains('first-c')
      light.current.finish(() => {
        if (isLampOn) lamp?.goDark()
        if (hasMatch && isLampOn) lamp?.pullCord()
        setIsDark(true)
      })
    },
  })
  const hasEnd = end !== null
  useEffect(() => {
    const root = findRoot()
    if (!hasEnd || !root) return
    finish(root)
    const timer = setTimeout(() => {
      root.remove()
    }, END_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [hasEnd, finish])
  return isDark
}
