import { useEffect, useMemo, type DependencyList } from 'react'
import type { BufferGeometry } from 'three'

/** Builds geometries and frees them on the graphics card when the size of the room changes. */
export function useGeometries<T extends Record<string, BufferGeometry>>(build: () => T, keys: DependencyList): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/use-memo
  const geometries = useMemo(build, keys)
  useEffect(
    () => () => {
      // A geometry that comes back after this gets its buffers again.
      for (const geometry of Object.values(geometries)) geometry.dispose()
    },
    [geometries],
  )
  return geometries
}
