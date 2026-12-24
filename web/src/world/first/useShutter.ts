import { useEffect, useLayoutEffect, useState } from 'react'
import type { Engine } from '../Engine.ts'
import { isHolding, library } from './hold.ts'
import { openShutter, reachStage } from './shutter.ts'

interface Load {
  engine: Engine | null
  /** `false` without WebGL: the shutter opens on the lists. */
  hasScene: boolean
  /** The empty room is drawn. */
  isShown: boolean
  hasFonts: boolean
  isSessionKnown: boolean
  hasLibrary: boolean
  /** There are no books to wait for: nobody is signed in, or the library didn't load. */
  isWithoutBooks: boolean
}

/** The papers have motions of the style sheet. */
const hasMotion = () => document.getAnimations().some(({ effect }) => effect instanceof KeyframeEffect && effect.target?.closest('.world'))

/** The room is still for this number of frames before the shutter opens. */
const STILL_FRAMES = 3

/**
 * The shutter waits for the pictures of the books in view, but not longer than this. A picture that comes later stays off its book until the reader
 * takes the book.
 */
const COVERS_MS = 2000

/** The part of the stage `room` until all shaders are ready. The first frames follow. */
const SHADERS_SHARE = 0.8

/**
 * Moves the sign of progress on the shutter, and opens the shutter when the room is ready and at rest (P-102).
 *
 * @returns `isOpen`: the reader can use the room. `isLifted`: the shutter is gone, so a screen reader can hear the room.
 */
export function useShutter({ engine, hasScene, isShown, hasFonts, isSessionKnown, hasLibrary, isWithoutBooks }: Load) {
  const [isHeld, setIsHeld] = useState(isHolding)
  const [isOpen, setIsOpen] = useState(false)
  const [isLifted, setIsLifted] = useState(false)
  useEffect(() => {
    void library.then(() => {
      setIsHeld(false)
    })
  }, [])
  useEffect(() => {
    engine?.watchPreparation((share) => {
      reachStage('room', share * SHADERS_SHARE)
    })
  }, [engine])
  const isDrawn = isShown || !hasScene
  useEffect(() => {
    if (isDrawn) reachStage('room')
  }, [isDrawn])
  useEffect(() => {
    if (hasFonts) reachStage('fonts')
  }, [hasFonts])
  useEffect(() => {
    if (isSessionKnown) reachStage('session')
  }, [isSessionKnown])
  useEffect(() => {
    if (hasLibrary && !isHeld) reachStage('library')
  }, [hasLibrary, isHeld])

  // Nobody sees the motions behind the shutter, so they end at once.
  useLayoutEffect(() => {
    if (!engine || isOpen) return
    engine.showEmptyShelves(true)
    engine.setHidden(true)
    return () => {
      engine.setHidden(false)
    }
  }, [engine, isOpen])

  const isReady = isDrawn && hasFonts && !isHeld && (hasLibrary || isWithoutBooks)
  useEffect(() => {
    if (!isReady || isOpen) return
    let request = 0
    let frames = -1
    let still = 0
    let stillAt: number | null = null
    const look = () => {
      const isStill = !hasScene || (engine !== null && engine.isSettled && engine.frames === frames && !hasMotion())
      still = isStill ? still + 1 : 0
      frames = engine?.frames ?? -1
      if (still >= STILL_FRAMES && stillAt === null) {
        stillAt = performance.now()
        performance.mark('room without covers')
      }
      const isWaiting = stillAt !== null && performance.now() - stillAt < COVERS_MS && (engine?.field.isWaitingForCovers ?? false)
      if (still < STILL_FRAMES || isWaiting) request = requestAnimationFrame(look)
      else {
        performance.mark('room still')
        setIsOpen(true)
      }
    }
    look()
    return () => {
      cancelAnimationFrame(request)
    }
  }, [engine, hasScene, isReady, isOpen])
  useEffect(() => {
    if (!isOpen) return
    void openShutter(hasScene).then(() => {
      setIsLifted(true)
    })
    // The shutter opens one time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])
  return { isOpen, isLifted }
}
