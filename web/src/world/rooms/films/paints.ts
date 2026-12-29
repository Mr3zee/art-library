import { DoubleSide, Vector2, type Material } from 'three'
import colors from '../../../design/films.colors.json' with { type: 'json' }
import type { Materials, SharedMaterials } from '../../materials/materials.ts'
import { paintNamed } from '../../materials/paintNamed.ts'
import { createSolidMaterial, type NightUniforms } from '../../materials/solidMaterial.ts'
import type { PaintLook } from '../RoomDescription.ts'

/** The color of the hand: the thing that the reader presses or pulls has it, and nothing else. */
export const ORANGE = colors.hand

/** Enamel from the oven, or polished bakelite: a sharp light, and a skin that is a little uneven, as the skin of an orange. */
const lacquer = (color: string, roughness: number) => ({ surfaces: { paper } }: SharedMaterials) =>
  createSolidMaterial({ color, roughness, normalMap: paper.normal, normalScale: new Vector2(0.07, 0.07) }, { tile: paper.tile })

/** The marks of a wide brush: long fine lines across the front. */
const STROKES = { width: 130, height: 620 }
/** Oil paint from a brush on wood. The hand rubs it thin at the edges. */
const brushed = (color: string, wear: number) => ({ surfaces: { pages } }: SharedMaterials) =>
  createSolidMaterial({ color, roughness: 0.36, normalMap: pages.normal, normalScale: new Vector2(0.5, 0.2) }, { detail: pages.detail, tile: STROKES, hasRoots: true, wear })

export const PAINTS = {
  /** Bare steel. It has no picture: the brushed one is made for a wide sheet of brass, and its long lines look like the grain of pale wood on a small thing. */
  chrome: { color: colors.chrome, metalness: 0.92, roughness: 0.3, isMetal: true },
  /** Enamel that is as sharp as the orange one. A duller light would lie on the whole flat plate as a pale cloud. */
  petrol: lacquer(colors.petrol, 0.2),
  ivory: { color: colors.ivory, metalness: 0, roughness: 0.46 },
  /** The enamel of the light table. */
  cream: lacquer(colors.ivory, 0.32),
  /** The pale rail on the wall: oil paint from a brush that went along it. */
  rail: brushed(colors.rail, 0.3),
  /** Developed film with an amber tone. It is as glossy as the film of the leader, so a lamp is a small light on it and no pale cloud. */
  film: { color: colors.film, metalness: 0, roughness: 0.22 },
  /** The edges of many turns of film on a reel, and the strip of the lever. */
  stock: { color: colors.stock, metalness: 0, roughness: 0.2 },
  black: { color: colors.black, metalness: 0, roughness: 0.42 },
  /** Bakelite, enamel, and lacquered wood in the color of the hand. All of them shine in the same way. */
  orange: lacquer(ORANGE, 0.2),
  /** Two stripes from a brush on the boards of the crate. */
  stripe: brushed(ORANGE, 0.7),
  /** The fronts of the drawers. Each drawer has a color of its own on it. */
  white: brushed(colors.white, 0.35),
  /** The projector: painted cast metal, and its lamp behind the slots. */
  sage: lacquer(colors.sage, 0.34),
  /** Hammered enamel on the base of the projector. */
  graphite: ({ surfaces: { leather } }: SharedMaterials) =>
    createSolidMaterial({ color: colors.graphite, roughness: 0.34, normalMap: leather.normal, normalScale: new Vector2(0.17, 0.17) }, { tile: leather.tile }),
  /** Glass with the violet coat of a projection lens. */
  glass: { color: colors.glass, metalness: 0.75, roughness: 0.06 },
  /** The threads of the cloth in front of the loudspeaker, see `weave`, and its rubber feet. */
  grille: { color: colors.grille, metalness: 0, roughness: 0.7 },
  /** The cartridges, their labels, and the plates of the rack: one picture has all their colors and names. */
  print: ({ surfaces: { paper }, night }: SharedMaterials) => {
    /** The labels get the light of a paper when the reader comes near, and the cases keep the light of the room. */
    const near = { value: 0 }
    const labelLight: NightUniforms = {
      uNight: { get value() { return night.uNight.value * near.value } },
      uNightPage: night.uNightPage,
      uDayPage: { get value() { return night.uDayPage.value * near.value } },
      uOwnLight: near,
    }
    return Object.assign(
      createSolidMaterial({ color: 'white', roughness: 0.4, side: DoubleSide, normalMap: paper.normal, normalScale: new Vector2(0.08, 0.08) }, { hasPictures: true, isPaperOpaque: true, tile: paper.tile, night: labelLight }),
      { near },
    )
  },
} as const satisfies Record<string, PaintLook | ((shared: SharedMaterials) => Material)>

type Paint = keyof typeof PAINTS

/** The paints of this room among the materials of the engine. */
export const paintOf = (materials: Pick<Materials, 'paints'>, name: Paint): Material => paintNamed(materials, name)

/** How near the reader is to a material whose papers get more light then. */
export function nearOf(material: Material): { value: number } {
  if (!('near' in material)) throw new Error('This paint has the same light at each distance.')
  return material.near as { value: number }
}

/** Embossed tape: the letters are white where the tool stretched it. */
export const TAPE = { ...colors.tape, roughness: 0.52 }
/** White letters are too pale on orange, so they are dark. This tape is dull, because on a tape with a gloss, the lamp beside it makes the dark letters pale. */
export const HAND_TAPE = { ...colors.handTape, roughness: 0.95 }
