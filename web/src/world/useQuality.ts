import { useEffect } from 'react'
import type { Engine } from './Engine.ts'
import { FULL, SoftwareQuality, type Quality } from './quality.ts'

/**
 * Gives the engine the full quality. Only the tests without a graphics card get another one, see `SoftwareQuality`. The engine changes the picture
 * itself, without React, so the first frame of a motion already has it.
 *
 * @param mostPixels the pixels of the screen for one CSS pixel, up to `MAX_PIXEL_RATIO`
 */
export function useQuality(engine: Engine | null, mostPixels: number) {
  useEffect(() => {
    if (!engine) return
    const show = (quality: Quality) => {
      engine.setQuality(quality, Math.min(mostPixels, quality.pixelRatio))
    }
    if (!engine.materials.isSlow) {
      show(FULL)
      return
    }
    const software = new SoftwareQuality(show)
    software.frame(true)
    engine.watchFrames({
      onFrame: (isMoving) => {
        software.frame(isMoving, engine.motor.isHurried)
      },
      isPending: () => software.isPending,
    })
    return () => {
      engine.watchFrames(null)
      software.dispose()
    }
  }, [engine, mostPixels])
}
