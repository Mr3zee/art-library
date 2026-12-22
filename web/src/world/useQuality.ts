import { useEffect, useState } from 'react'
import type { Engine } from './Engine.ts'
import { LEVELS, QualityControl, type Quality } from './quality.ts'

/** Lowers the quality when the motions of the scene are slow. A scene at rest changes nothing. */
export function useQuality(engine: Engine | null): Quality {
  const [level, setLevel] = useState(0)
  useEffect(() => {
    if (!engine) return
    const control = new QualityControl()
    engine.watchFrameTime((milliseconds) => {
      if (control.add(milliseconds)) setLevel(control.level)
    })
    return () => {
      engine.watchFrameTime(null)
    }
  }, [engine])
  return LEVELS[level] ?? LEVELS[0]
}
