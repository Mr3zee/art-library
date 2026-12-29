import type { BufferGeometry } from 'three'
import { PART, SILK, toGeometry } from './caseGeometry.ts'

export interface SilkPoint {
  /** The middle of the strip: `aside` along the width of the free part, `up` over the edge of the pages, and `out` to the reader. */
  aside?: number
  up: number
  out: number
  /** The angle of the strip on the page, from its way down. */
  turned?: number
  /** The place on the free part, from 0 at its start to 1 at the cut end. Below 0, it is the way to the free part in parts of 100 mm, for the weave. */
  free: number
}

/**
 * A strip of silk that begins at `path`. The shader forms its free part.
 *
 * @param steps the parts of the free part
 * @param goes the way of the free part at its start: down in front of the pages, or out below the foot
 * @param wide the width of the strip in millimeters, where it is turned
 */
export function createSilk(kind: number, steps: number, goes: 'down' | 'out', path: readonly SilkPoint[], wide = 0): BufferGeometry {
  const [anchors, offsets, normals, parts, indices]: [number[], number[], number[], number[], number[]] = [[], [], [], [], []]
  const { up, out } = path.at(-1) ?? { up: 0, out: 0 }
  const points: SilkPoint[] = [...path, ...Array.from({ length: steps }, (_, index) => ({ up, out, free: (index + 1) / steps }))]
  points.forEach((point, index) => {
    const { aside = 0, up, out, turned = 0, free } = point
    const [before, after] = [points[index - 1] ?? point, points[index + 1] ?? point]
    const further = 25 * (after.free - before.free)
    const dUp = after.up - before.up - (goes === 'down' ? further : 0)
    const dOut = after.out - before.out + (goes === 'out' ? further : 0)
    const length = Math.hypot(dUp, dOut) || 1
    for (const across of [0, 1]) {
      const half = (across - 0.5) * wide
      anchors.push(across, 0, 0, 0)
      offsets.push(aside + half * (Math.cos(turned) - 1), up + half * Math.sin(turned), out)
      normals.push(...(turned === 0 ? [0, dOut / length, -dUp / length] : [0, 0, 1]))
      parts.push(PART.edge, kind, free)
    }
    if (index === 0) return
    const at = index * 2
    indices.push(at - 2, at, at + 1, at - 2, at + 1, at - 1)
  })
  return toGeometry(anchors, offsets, normals, parts, indices)
}

/** A ribbon on the ribbon card. The shader folds its glued end, and it bends the rest. */
export const createCardRibbon = (): BufferGeometry => createSilk(SILK.card, 24, 'down', [{ up: 0, out: 0, free: 0 }])
