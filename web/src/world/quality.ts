import { useEffect, useState } from 'react'
import type { Engine } from './Engine.ts'

/** More pixels than this aren't visible, and they cost time and memory. */
export const MAX_PIXEL_RATIO = 2

interface Quality {
  pixelRatio: number
  shadowSize: number
}

const LEVELS: readonly [Quality, ...Quality[]] = [
  { pixelRatio: 2, shadowSize: 2048 },
  { pixelRatio: 1.5, shadowSize: 2048 },
  { pixelRatio: 1.25, shadowSize: 1024 },
  { pixelRatio: 1, shadowSize: 1024 },
]
const SAMPLE = 24
/** A frame of a motion that is longer than this looks rough. */
const SLOW_MS = 24
const LONGEST_MS = 200

/**
 * Lowers the quality when the motions of the scene are slow. It measures only frames that follow each other, so a
 * scene at rest changes nothing. The quality doesn't go up again, because it would go up and down.
 */
export function useQuality(engine: Engine | null): Quality {
  const [level, setLevel] = useState(0)
  useEffect(() => {
    if (!engine) return
    const times: number[] = []
    engine.watchFrameTime((milliseconds) => {
      if (milliseconds > LONGEST_MS) return
      times.push(milliseconds)
      if (times.length < SAMPLE) return
      const median = times.sort((a, b) => a - b)[SAMPLE / 2] ?? 0
      times.length = 0
      if (median > SLOW_MS) setLevel((last) => Math.min(LEVELS.length - 1, last + 1))
    })
    return () => {
      engine.watchFrameTime(null)
    }
  }, [engine])
  return LEVELS[level] ?? LEVELS[0]
}
