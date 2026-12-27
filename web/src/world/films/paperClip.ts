import type { BufferGeometry } from 'three'
import { tube } from '../objects/shapes.ts'

const WIRE_MM = 0.3
/** The wire in front of the note, and the one behind the card. The middle of the clip is on the lower edge of the card. */
const [FRONT, BACK] = [0.95, -0.8]

/** The clip that holds the private note on a card: one wire with three round turns. It is on the edge of the card, as a real clip must be. */
export const createPaperClip = (): BufferGeometry => tube([
  [2.4, 1.2, FRONT], [2.4, 7.6, FRONT], [1.7, 9.4, FRONT], [0, 10.1, FRONT], [-1.7, 9.4, FRONT], [-2.4, 7.6, FRONT],
  [-2.4, -1.2, FRONT], [-1.9, -2.8, 0.5], [-0.6, -3.6, 0], [0.7, -2.8, -0.6], [1.2, -1.2, BACK],
  [1.2, 6.4, BACK], [0.8, 7.5, BACK], [0, 7.9, BACK], [-0.8, 7.5, BACK], [-1.2, 6.4, BACK], [-1.2, 2, BACK],
], WIRE_MM, 5, 8)
