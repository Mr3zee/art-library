import { useEffect } from 'react'
import type { Engine } from './Engine.ts'
import type { LateScript } from './lateScript.ts'

/** The room is still for this number of frames before the scripts load. */
const STILL_FRAMES = 3

/**
 * Loads the scripts that the first view doesn't need, one after the other. Each one starts while the room is at rest, so its work isn't in a motion.
 *
 * @param isLifted the shutter is gone
 */
export function useLateScripts(engine: Engine | null, isLifted: boolean, scripts: readonly LateScript<unknown>[]) {
  useEffect(() => {
    if (!isLifted) return
    let request = 0
    let frames = -1
    let still = 0
    const look = () => {
      const isStill = !engine || (engine.isSettled && engine.frames === frames)
      still = isStill ? still + 1 : 0
      frames = engine?.frames ?? -1
      const next = scripts.find((script) => script.read().phase === 'none')
      if (!next) return
      if (still >= STILL_FRAMES && !scripts.some((script) => script.read().phase === 'loading')) next.load()
      request = requestAnimationFrame(look)
    }
    look()
    return () => {
      cancelAnimationFrame(request)
    }
  }, [engine, isLifted, scripts])
}
