import { useEffect } from 'react'
import type { Engine } from './Engine.ts'
import { LEVELS, QualityControl, ratioAt, restOf, SharpRest } from './quality.ts'

/** The first frames of a tab that comes back are slow for other reasons. */
const RETURN_MS = 1000

/**
 * Lowers the quality while the motions of the scene are slow. The picture at rest is sharp again. The engine changes the picture itself, without
 * React, so the first frame of a motion already has the new level.
 *
 * @param mostPixels the pixels for one CSS pixel at rest
 */
export function useQuality(engine: Engine | null, mostPixels: number) {
  useEffect(() => {
    if (!engine) return
    const control = new QualityControl(engine.materials.isSlow)
    const show = (level: number) => {
      engine.setQuality(LEVELS[level] ?? LEVELS[0], ratioAt(level, mostPixels))
    }
    const rest = new SharpRest(show)
    show(0)
    if (control.isCrawling) rest.frame(true, control.level)
    let quietUntil = 0
    engine.watchFrames({
      onTime: (milliseconds) => {
        if (!document.hidden && performance.now() >= quietUntil) control.add(milliseconds)
      },
      onFrame: (isMoving) => {
        rest.frame(isMoving, control.level, restOf(control, engine.motor.isHurried))
      },
      isPending: () => rest.isPending,
      onReady: () => {
        control.start(
          (level) => engine.measureFrame(ratioAt(level, mostPixels)),
          () => { engine.simplify() },
        )
      },
      keepLevel: (level) => {
        control.keep(level)
      },
    })
    const restart = () => {
      control.restart()
      quietUntil = performance.now() + RETURN_MS
    }
    document.addEventListener('visibilitychange', restart)
    return () => {
      document.removeEventListener('visibilitychange', restart)
      engine.watchFrames(null)
      rest.dispose()
    }
  }, [engine, mostPixels])
}
