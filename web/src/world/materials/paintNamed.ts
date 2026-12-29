import { MeshStandardMaterial, type Material } from 'three'
import type { Materials } from './materials.ts'

/** A paint of the room, see `RoomLook.paints`. */
export function paintNamed({ paints }: Pick<Materials, 'paints'>, name: string): Material {
  const paint = paints[name]
  if (!paint) throw new Error(`The room has no paint "${name}".`)
  return paint
}

/** A paint that an object gives a picture of its own. */
export function litPaintNamed(materials: Pick<Materials, 'paints'>, name: string): MeshStandardMaterial {
  const paint = paintNamed(materials, name)
  if (!(paint instanceof MeshStandardMaterial)) throw new Error(`The paint "${name}" has no picture.`)
  return paint
}

/** By night, a paper at its place in the room gets this part of the light of a page in the hand. */
export const PAPER_IN_ROOM = 0.5

/** How much of the light of a page the sheet of this paint has that goes to the hand, see `inHand` in `solidMaterial.ts`. */
export function inHandOf(paint: Material): { value: number } {
  if (!('inHand' in paint)) throw new Error('No paper of this paint goes to the hand.')
  return paint.inHand as { value: number }
}
