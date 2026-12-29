import type { BufferGeometry } from 'three'
import { PART, toGeometry } from '../books/caseGeometry.ts'

/** The leader of a film: a flat strip that hangs down. */
export function createTail(): BufferGeometry {
  const anchors: number[] = []
  const offsets: number[] = []
  const normals: number[] = []
  const parts: number[] = []
  const indices: number[] = []
  const steps = 12
  for (let step = 0; step <= steps; step++) {
    for (const x of [0, 1]) {
      anchors.push(x, -step / steps, 0, 0)
      offsets.push(0, step === steps ? -x * 3.5 : 0, 0)
      normals.push(0, 0, 1)
      parts.push(PART.edge, 1, 0)
    }
    if (step === 0) continue
    const at = step * 2
    indices.push(at - 2, at, at + 1, at - 2, at + 1, at - 1)
  }
  return toGeometry(anchors, offsets, normals, parts, indices)
}
