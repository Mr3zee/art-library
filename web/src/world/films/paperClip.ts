import type { BufferGeometry } from 'three'
import { tube } from '../objects/shapes.ts'

const WIRE_MM = 0.3
/** The outer turn is behind the note, and the inner one is in front of it. The middle of the clip is at the upper edge of the note. */
const [BACK, FRONT] = [0.3, 0.95]

/** The clip that holds the private note on a card: one wire with three round turns. */
export const createPaperClip = (): BufferGeometry => tube([
  [-3, 3, BACK], [-3, -6.6, BACK], [-2.1, -8.7, BACK], [0, -9.6, BACK], [2.1, -8.7, BACK], [3, -6.6, BACK],
  [3, 0.6, BACK], [3, 6.2, 0.6], [2.2, 8, FRONT], [0.4, 8.8, FRONT], [-1.4, 8, FRONT], [-2.2, 6.2, FRONT],
  [-2.2, -4.5, FRONT], [-1.6, -5.9, FRONT], [-0.2, -6.5, FRONT], [1.2, -5.9, FRONT], [1.8, -4.5, FRONT], [1.8, 4, FRONT],
], WIRE_MM, 5, 8)
