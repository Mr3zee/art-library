import { useEffect } from 'react'
import type { Engine } from './Engine.ts'
import type { LateScript } from './lateScript.ts'

/** The room is still for this number of frames before the scripts load. */
const STILL_FRAMES = 3

/**
 * Loads the scripts that the first view doesn't need, one after the other. Each one starts while the room is at rest, so its work isn't in a motion.
 *
 * After the last one, the start is complete, see `Engine.isStartComplete`.
 *
 * @param isLifted the shutter is gone
 */
export function useLateScripts(engine: Engine | null, isLifted: boolean, scripts: readonly LateScript<unknown>[]) {
  useEffect(() => {
    engine?.setStartComplete(false)
    if (!isLifted) return
    let request = 0
    let frames = -1
    let still = 0
    const look = () => {
      const isStill = !engine || (engine.isSettled && engine.frames === frames)
      still = isStill ? still + 1 : 0
      frames = engine?.frames ?? -1
      const next = scripts.find((script) => script.read().phase === 'none')
      const isLoading = scripts.some((script) => script.read().phase === 'loading')
      if (!next && !isLoading) {
        engine?.setStartComplete(true)
        return
      }
      if (next && still >= STILL_FRAMES && !isLoading) next.load()
      request = requestAnimationFrame(look)
    }
    look()
    return () => {
      cancelAnimationFrame(request)
    }
  }, [engine, isLifted, scripts])
}
