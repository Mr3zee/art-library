import type { Material } from 'three'
import type { Materials } from '../../materials/materials.ts'
import type { PaintLook } from '../RoomDescription.ts'

/** The color of the hand: the thing that the reader presses or pulls has it, and nothing else. */
export const ORANGE = '#dd4f14'

export const PAINTS = {
  chrome: { color: '#c3c8ca', metalness: 0.9, roughness: 0.34, isBrushed: true },
  petrol: { color: '#17434a', metalness: 0, roughness: 0.36 },
  ivory: { color: '#ecdfc0', metalness: 0, roughness: 0.46 },
  /** The pale rail on the wall. */
  rail: { color: '#ddcba0', metalness: 0, roughness: 0.62 },
  /** Developed film with an amber tone. */
  film: { color: '#8a4514', metalness: 0, roughness: 0.24 },
  black: { color: '#1b1817', metalness: 0, roughness: 0.42 },
  orange: { color: ORANGE, metalness: 0, roughness: 0.4 },
  /** Each drawer has a color of its own on it. */
  white: { color: '#ffffff', metalness: 0, roughness: 0.42 },
  green: { color: '#123528', metalness: 0, roughness: 0.32 },
} as const satisfies Record<string, PaintLook>

type Paint = keyof typeof PAINTS

/** The paints of this room among the materials of the engine. */
export function paintOf({ paints }: Materials, name: Paint): Material {
  const paint = paints[name]
  if (!paint) throw new Error(`The room has no paint "${name}".`)
  return paint
}

/** Embossed tape: the letters are white where the tool stretched it. */
export const TAPE = { ground: '#171413', ink: '#fbf5e6', roughness: 0.62 }
/** White letters are too pale on orange, so they are dark. */
export const HAND_TAPE = { ground: '#ff9f63', ink: '#160702' }
