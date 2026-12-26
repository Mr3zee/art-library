import type { Material } from 'three'
import { tokens } from '../../../design/design.ts'
import colors from '../../../design/games.colors.json' with { type: 'json' }
import type { Materials } from '../../materials/materials.ts'
import { paintNamed } from '../../materials/paintNamed.ts'
import type { LampLight, RoomLook } from '../RoomDescription.ts'
import { createShadeMaterial } from '../../materials/softMaterials.ts'
import { createLacquer } from './lacquer.ts'

export const PAINTS = {
  /** The red sheet steel. */
  red: createLacquer(colors.red),
  /** The painted tube of the frame. */
  silver: { color: colors.silver, metalness: 0.8, roughness: 0.42, isBrushed: true },
  /** The locks: polished steel. */
  steel: { color: colors.steel, metalness: 1, roughness: 0.2 },
  /** Places without light. */
  dark: { color: colors.dark, metalness: 0, roughness: 1 },
  /** Soft shades with a cool tone: on white, the usual ones look like dirt. */
  wallShade: () => createShadeMaterial(colors.shade, 0.17),
  floorShade: () => createShadeMaterial(colors.shade, 0.34),
  footShade: () => createShadeMaterial(colors.shade, 0.7, true),
} as const satisfies RoomLook['paints']

/** The paints of this room among the materials of the engine. */
export const paintOf = (materials: Pick<Materials, 'paints'>, name: keyof typeof PAINTS): Material => paintNamed(materials, name)

/** A nearly white lamp in a white room: the walls give back much of its light, so the shadows are soft and the doors are even. */
export const LIGHT: LampLight = { color: colors.lamp, power: 1.7, distance: 1.1, around: 0.36, fromWalls: 0.944 }
/** The white room is brighter at night than the wooden ones. */
export const NIGHT_LIGHT = tokens['light.night'] * 1.3
