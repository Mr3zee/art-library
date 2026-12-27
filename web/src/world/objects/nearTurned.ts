import type { BufferGeometry } from 'three'
import { GRAIN_OF_ROUND } from './roundness.ts'
import { turned } from './turned.ts'

/**
 * A turned piece that the reader sees much nearer than the other ones. Its outline is so many times closer to the real curve: it has the facets and
 * the rings of a larger piece, and then it gets its real size. Its scratches keep their size.
 */
export function nearTurned(profile: readonly (readonly [number, number])[], times: number): BufferGeometry {
  const geometry = turned(profile.map(([r, y]) => [r * times, y * times] as const)).scale(1 / times, 1 / times, 1 / times)
  const widest = Math.max(...profile.map(([r]) => r))
  const around = GRAIN_OF_ROUND.around(widest) / GRAIN_OF_ROUND.around(widest * times)
  const uv = geometry.getAttribute('uv')
  for (let index = 0; index < uv.count; index++) uv.setXY(index, uv.getX(index) * around, uv.getY(index) / times)
  return geometry
}
