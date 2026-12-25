import type { Material } from 'three'
import type { Materials } from './materials.ts'

/** A paint of the room, see `RoomLook.paints`. */
export function paintNamed({ paints }: Pick<Materials, 'paints'>, name: string): Material {
  const paint = paints[name]
  if (!paint) throw new Error(`The room has no paint "${name}".`)
  return paint
}
