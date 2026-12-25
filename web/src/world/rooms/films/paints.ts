import type { Material } from 'three'
import colors from '../../../design/films.colors.json' with { type: 'json' }
import type { Materials } from '../../materials/materials.ts'
import { paintNamed } from '../../materials/paintNamed.ts'
import type { PaintLook } from '../RoomDescription.ts'

/** The color of the hand: the thing that the reader presses or pulls has it, and nothing else. */
export const ORANGE = colors.hand

export const PAINTS = {
  chrome: { color: colors.chrome, metalness: 0.9, roughness: 0.34, isBrushed: true },
  petrol: { color: colors.petrol, metalness: 0, roughness: 0.36 },
  ivory: { color: colors.ivory, metalness: 0, roughness: 0.46 },
  /** The pale rail on the wall. */
  rail: { color: colors.rail, metalness: 0, roughness: 0.62 },
  /** Developed film with an amber tone. */
  film: { color: colors.film, metalness: 0, roughness: 0.24 },
  black: { color: colors.black, metalness: 0, roughness: 0.42 },
  orange: { color: ORANGE, metalness: 0, roughness: 0.4 },
  /** Each drawer has a color of its own on it. */
  white: { color: colors.white, metalness: 0, roughness: 0.42 },
  /** The projector: painted cast metal, and its lamp behind the slots. */
  sage: { color: colors.sage, metalness: 0, roughness: 0.46 },
} as const satisfies Record<string, PaintLook>

type Paint = keyof typeof PAINTS

/** The paints of this room among the materials of the engine. */
export const paintOf = (materials: Pick<Materials, 'paints'>, name: Paint): Material => paintNamed(materials, name)

/** Embossed tape: the letters are white where the tool stretched it. */
export const TAPE = { ...colors.tape, roughness: 0.62 }
/** White letters are too pale on orange, so they are dark. */
export const HAND_TAPE = colors.handTape
