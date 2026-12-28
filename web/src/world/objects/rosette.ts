import { addKnob, facing } from './parts.ts'
import type { SolidBuilder } from './SolidBuilder.ts'
import { turned } from './turned.ts'

/** The thickness of a rosette. A knob stands on it. */
const ROSETTE_MM = 1.8

/** The round brass plate below a knob. Its edge doesn't touch the wood, so a thin shadow goes around it. */
function addRosette(brass: SolidBuilder, x: number, y: number, z: number, radius: number) {
  const edge = radius * 0.1
  brass.add(turned([[0, 0], [radius - edge, 0], [radius - edge, 0.35], [radius, 0.55], [radius, 1], [radius - edge, 1.45], [radius * 0.72, 1.55], [radius * 0.66, ROSETTE_MM], [0, ROSETTE_MM]]), facing(x, y, z))
}

/** The knob of a door on its rosette. */
export function addDoorKnob(brass: SolidBuilder, x: number, y: number, z: number) {
  addRosette(brass, x, y, z, 8.4)
  addKnob(brass, x, y, z + ROSETTE_MM, 4.8)
}
