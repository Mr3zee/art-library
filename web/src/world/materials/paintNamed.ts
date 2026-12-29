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
