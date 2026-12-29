import { BufferAttribute, BufferGeometry } from 'three'
import { addGrain } from '../../objects/paperSheet.ts'
import { SLOT, type Slot } from './boxPlan.ts'

/** The end of a paper that hangs out of its slot. */
export const TONGUE = { long: 27, narrower: 6 } as const
export const widthOfTongue = ({ width }: Slot): number => width - TONGUE.narrower
const ROWS = 14
/** The paper goes over the lip of the slot in this circle, and then it hangs down in front of the molding. */
const BEND = 5.5
const FRONT = 8.6
/** Without a print, the end of the paper is so far behind the face. */
const BEHIND = 22
const QUARTER = (Math.PI / 2) * BEND

/** A place on the way of the paper. @param on the way from the slot, below 0 inside of the box */
function onPath(on: number): { y: number; z: number; ny: number; nz: number } {
  const flat = FRONT - BEND
  if (on <= flat) return { y: SLOT.y, z: on, ny: 1, nz: 0 }
  if (on <= flat + QUARTER) {
    const angle = (on - flat) / BEND
    return { y: SLOT.y - BEND * (1 - Math.cos(angle)), z: flat + BEND * Math.sin(angle), ny: Math.cos(angle), nz: Math.sin(angle) }
  }
  return { y: SLOT.y - BEND - (on - flat - QUARTER), z: FRONT, ny: 0, nz: 1 }
}

/** The end of a paper as a net. Its words are on the part that hangs. @param rect its picture */
export function buildTongue(slot: Slot, rect: readonly [number, number, number, number]): BufferGeometry {
  const [positions, uvs, indices]: [number[], number[], number[]] = [[], [], []]
  for (let row = 0; row <= ROWS; row++) {
    for (const side of [0, 1]) {
      positions.push(slot.x + (side - 0.5) * widthOfTongue(slot), -(row / ROWS) * TONGUE.long, 0)
      uvs.push(side, 1 - row / ROWS)
    }
    if (row === ROWS) continue
    const first = row * 2
    indices.push(first, first + 2, first + 3, first, first + 3, first + 1)
  }
  const count = positions.length / 3
  const geometry = new BufferGeometry()
  const parts = [['position', positions, 3], ['normal', Array.from({ length: count }, () => [0, 0, 1]).flat(), 3], ['uv', uvs, 2], ['tint', Array.from({ length: count }, () => 1), 1], ['pictureRect', Array.from({ length: count }, () => rect).flat(), 4]] as const
  for (const [name, values, size] of parts) geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size))
  return addGrain(geometry.setIndex(indices))
}

/** @param out how much of the paper is out of the slot, from 0 to 1. @param down the way from its upper end to a point */
export const placeOnTongue = (out: number, down: number) => onPath((out - 1) * TONGUE.long - Math.max(0, 1 - out) * BEHIND + down)
