import type { BufferGeometry } from 'three'
import { tokens } from '../../design/design.ts'
import { addFrame, addScrew } from './parts.ts'
import { SolidBuilder } from './SolidBuilder.ts'

export const HOLDER_SIDE = 9

export function labelSize() {
  return { width: tokens['size.label-width'] + 18, height: Math.min(tokens['size.plank'] * 0.78, 17) }
}

/** The size of the paper in its holder. */
export function labelPaper() {
  const { width, height } = labelSize()
  return { width: width - HOLDER_SIDE * 2 + 1, height: height - 2 }
}

/** The holder with the middle of its back at the origin. */
export function buildHolder(): BufferGeometry {
  const brass = new SolidBuilder()
  const { width, height } = labelSize()
  addFrame(brass, -width / 2 + HOLDER_SIDE - 1, -height / 2, 0, width - 2 * HOLDER_SIDE + 2, height, 1.6)
  for (const side of [-1, 1]) {
    const x = side * (width / 2 - HOLDER_SIDE / 2)
    // The inner corners of the tab are behind the frame.
    const tab = HOLDER_SIDE + 0.4
    brass.plate({ x: side === 1 ? width / 2 - tab : -width / 2, y: -height / 2 + 1.4, z: 0, width: tab, height: height - 2.8, depth: 1.5, bevel: 0.6, round: 3, crown: 0.26, corners: 2 })
    addScrew(brass, x, 0, 1.4, 2, side * 0.6)
  }
  return brass.build()
}
