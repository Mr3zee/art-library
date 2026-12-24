import { useEffect, useState } from 'react'
import type { Engine } from './Engine.ts'
import { LEVELS, QualityControl, restOf, SharpRest, type Quality } from './quality.ts'

/** The first frames of a tab that comes back are slow for other reasons. */
const RETURN_MS = 1000

/** Lowers the quality while the motions of the scene are slow. The picture at rest is sharp again. */
export function useQuality(engine: Engine | null): Quality {
  const [level, setLevel] = useState(0)
  useEffect(() => {
    if (!engine) return
    const control = new QualityControl(engine.materials.isSlow)
    const rest = new SharpRest(setLevel)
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
      setLevel(0)
    }
  }, [engine])
  return LEVELS[level] ?? LEVELS[0]
}
