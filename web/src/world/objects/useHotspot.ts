import { useEffect } from 'react'
import type { Box3 } from 'three'
import { useLatest } from '../../useLatest.ts'
import type { Engine, Hotspot } from '../Engine.ts'

/** Makes an object of the room react to the pointer. */
export function useHotspot(engine: Engine, box: Box3, onPress: () => void, onHover: (isHovered: boolean) => void = () => undefined) {
  const handlers = useLatest({ onPress, onHover })
  useEffect(() => {
    const hotspot: Hotspot = { box, ...handlers }
    engine.hotspots.add(hotspot)
    return () => {
      engine.hotspots.delete(hotspot)
    }
  }, [engine, box, handlers])
}
