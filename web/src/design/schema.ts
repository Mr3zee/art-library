/**
 * The type and the range of each design token. A design (`*.design.json`) has a value for each token.
 *
 * - `color`: `#rrggbb`.
 * - `number`: a number in [min, max]. The unit decides the CSS value. `mm` is a millimeter of the room,
 *   so it scales with the scene.
 * - `font`: one of the self-hosted families in `fonts.ts`.
 * - `easing`: the four numbers of a cubic Bezier curve.
 * - `spring`: a Motion spring. The duration is the time until the object looks settled.
 */
export type TokenSpec =
  | { type: 'color' }
  | { type: 'number'; unit: Unit; min: number; max: number }
  | { type: 'font' }
  | { type: 'easing' }
  | { type: 'spring'; maxDuration: number; maxBounce: number }

export type Unit = 'mm' | 'px' | 'ms' | 'deg' | 'hz' | 'ratio'

export type Easing = readonly [number, number, number, number]

export interface Spring {
  duration: number
  bounce: number
}

const color = { type: 'color' } as const
const font = { type: 'font' } as const
const easing = { type: 'easing' } as const
const spring = { type: 'spring', maxDuration: 1.5, maxBounce: 0.6 } as const

function number<const U extends Unit>(unit: U, min: number, max: number) {
  return { type: 'number', unit, min, max } as const
}

export const tokenSchema = {
  // Materials.
  'color.oak.light': color,
  'color.oak.base': color,
  'color.oak.dark': color,
  'color.oak.grain': color,
  'color.wall.base': color,
  'color.wall.dark': color,
  'color.floor.base': color,
  'color.brass.light': color,
  'color.brass.base': color,
  'color.brass.dark': color,
  'color.paper.light': color,
  'color.paper.base': color,
  'color.paper.dark': color,
  'color.paper.rule': color,
  'color.paper.margin': color,
  'color.pages.base': color,
  'color.shade.light': color,
  'color.shade.base': color,
  'color.feather.light': color,
  'color.feather.base': color,
  'color.feather.dark': color,
  'color.rubber': color,
  'color.leather.light': color,
  'color.placeholder.cloth': color,
  'color.placeholder.text': color,
  // Inks.
  'color.ink.print': color,
  'color.ink.faded': color,
  'color.ink.pen': color,
  'color.ink.stamp': color,
  'color.ink.gold': color,
  'color.ink.gold-light': color,
  'color.headband.light': color,
  'color.headband.dark': color,
  // The ribbon of each built-in status.
  'color.ribbon.unread': color,
  'color.ribbon.reading': color,
  'color.ribbon.read': color,
  'color.ribbon.postponed': color,
  'color.ribbon.dropped': color,
  // Light.
  'color.light': color,
  'color.shadow': color,
  'color.dusk': color,
  'color.bounce': color,
  'color.focus': color,
  'light.glow': number('ratio', 0, 0.8),
  'light.vignette': number('ratio', 0, 0.9),
  'light.ambient-occlusion': number('ratio', 0, 1),
  'light.reading-dim': number('ratio', 0.3, 0.95),
  'light.bounce': number('ratio', 0, 0.6),
  'light.sway': number('mm', 0, 80),

  /** The brightness of the lamp on the middle of the bookcase, and of the light from the room around it. */
  'light.lamp': number('ratio', 0.5, 8),
  'light.environment': number('ratio', 0.05, 1.5),
  'light.exposure': number('ratio', 0.4, 2),
  /** The place of the light: in front of the bookcase and above the floor, in parts of the size of the view. */
  'light.lamp-distance': number('ratio', 0.4, 1.2),
  'light.lamp-height': number('ratio', 0.8, 1.8),
  'light.shadow-softness': number('ratio', 0, 6),

  // Physical materials. A design can't make a mirror: a roughness has a lower limit.
  'material.cloth.roughness': number('ratio', 0.6, 1),
  'material.cloth.sheen': number('ratio', 0, 1),
  'material.leather.roughness': number('ratio', 0.3, 0.9),
  'material.jacket.roughness': number('ratio', 0.25, 0.9),
  'material.wood.roughness': number('ratio', 0.3, 1),
  'material.brass.roughness': number('ratio', 0.15, 0.7),
  'material.foil.roughness': number('ratio', 0.2, 0.7),
  'material.foil.metalness': number('ratio', 0, 0.9),
  'material.enamel.roughness': number('ratio', 0.1, 0.8),
  'material.stamp-depth': number('ratio', 0, 1),

  // Textures.
  'texture.oak.strength': number('ratio', 0, 1),
  'texture.oak.fiber': number('ratio', 0.05, 0.9),
  'texture.oak.figure': number('ratio', 0.002, 0.03),
  'texture.oak.pores': number('ratio', 0, 1),
  'texture.oak.rays': number('ratio', 0, 1),
  'texture.oak.knots': number('ratio', 0, 1.6),
  'texture.cloth.strength': number('ratio', 0, 1),
  'texture.cloth.weave': number('mm', 0.4, 2),
  'texture.cloth.slub': number('ratio', 0, 1),
  'texture.leather.strength': number('ratio', 0, 1),
  'texture.leather.grain': number('mm', 0.8, 5),
  'texture.paper.strength': number('ratio', 0, 1),
  'texture.brass.strength': number('ratio', 0, 1),
  'texture.brass.patina': number('ratio', 0, 1),
  'texture.pages.strength': number('ratio', 0, 1),
  'texture.wear.strength': number('ratio', 0, 1),
  'texture.wall.strength': number('ratio', 0, 1),

  // Typography.
  'font.spine.old-style': font,
  'font.spine.modern': font,
  'font.spine.condensed': font,
  'font.spine.geometric': font,
  'font.label': font,
  'font.print': font,
  'font.typewriter': font,
  'font.stamp': font,
  'font.handwriting': font,
  'size.spine-text.min': number('mm', 4, 8),
  'size.spine-text.max': number('mm', 10, 26),
  'size.label-text': number('mm', 5, 12),
  'size.sticker-text': number('mm', 5, 10),
  'size.cover-title': number('mm', 8, 18),
  'size.cover-author': number('mm', 5, 11),
  'size.sign-text': number('mm', 9, 18),
  'size.sign-note': number('mm', 9, 15),
  'size.tag-text': number('mm', 8, 14),
  'size.print-text': number('px', 11, 20),
  'size.handwriting': number('px', 15, 30),
  'size.stamp-text': number('px', 11, 20),
  'size.title-text': number('px', 18, 40),

  // The room, in millimeters.
  'size.wall-above': number('mm', 0, 120),
  'size.cornice': number('mm', 12, 70),
  'size.plank': number('mm', 12, 34),
  'size.stile': number('mm', 14, 50),
  'size.base': number('mm', 24, 90),
  'size.floor': number('mm', 12, 80),
  'size.board-depth': number('mm', 170, 280),
  'size.headroom': number('mm', 6, 50),
  'size.bay-min': number('mm', 240, 500),
  'size.margin': number('mm', 8, 60),
  'size.aisle': number('mm', 40, 110),
  'size.cart-board': number('mm', 140, 280),
  'size.cart-post': number('mm', 8, 24),
  'size.caster': number('mm', 16, 40),
  'size.setback': number('mm', 4, 24),
  'size.misalignment': number('mm', 0, 12),
  'size.ribbon': number('mm', 3, 8),
  'size.ribbon-drop': number('mm', 12, 40),
  'size.label-width': number('mm', 50, 130),
  'size.duster': number('mm', 110, 240),
  'size.tag-width': number('px', 48, 90),
  'scene.scale': number('px', 0.9, 2),
  /** The vertical angle of the lens. A small angle has little distortion. */
  'scene.lens': number('deg', 8, 30),
  'scene.camera-height': number('ratio', 0.3, 0.6),
  'scene.camera-distance': number('ratio', 1.2, 4),
  'scene.parallax': number('mm', 0, 30),
  'scene.reading-height': number('ratio', 0.5, 0.86),

  // Edges.
  'radius.wood': number('mm', 0, 4),
  'radius.book': number('mm', 0, 3),
  'radius.paper': number('px', 0, 8),
  'radius.brass': number('mm', 0, 5),
  'shadow.contact': number('mm', 1, 12),
  'shadow.lifted': number('mm', 8, 60),
  'shadow.strength': number('ratio', 0, 1),

  // Sound. The volumes have low limits, because a design from another person must not be loud.
  'sound.volume': number('ratio', 0, 0.5),
  'sound.brightness': number('hz', 400, 4000),
  'sound.friction': number('ratio', 0, 1),
  'sound.impact': number('ratio', 0, 1),
  'sound.variation': number('ratio', 0, 0.3),

  // Motion.
  'motion.pull': spring,
  'motion.settle': spring,
  'motion.travel': spring,
  'motion.follow': spring,
  'motion.camera': spring,
  'motion.swing': spring,
  'motion.turn': number('ms', 200, 1500),
  'motion.open': number('ms', 200, 1500),
  'motion.light': number('ms', 100, 2000),
  'motion.fade': number('ms', 60, 400),
  'motion.slide': number('ms', 60, 500),
  'motion.shake': number('ms', 200, 1200),
  'motion.sweep': number('ms', 500, 3000),
  'motion.dust': number('ms', 500, 4000),
  'motion.lamp': number('ms', 800, 6000),
  'motion.weight': number('ratio', 0, 1.5),
  'motion.stagger': number('ms', 0, 120),
  'motion.sign': number('ms', 2000, 12000),
  'motion.tip': number('deg', 2, 20),
  'motion.lift': number('mm', 20, 140),
  'motion.cord': number('mm', 2, 30),
  'motion.sway': number('deg', 0, 20),
  'motion.push': number('deg', 0, 6),
  'motion.relax': number('deg', 0, 8),
  'motion.swing-angle': number('deg', 0, 60),
  'motion.lamp-angle': number('deg', 0.5, 14),
  'motion.pages-angle': number('deg', 0, 70),
  'motion.ribbon-angle': number('deg', 0, 20),
  'motion.shake-angle': number('deg', 0, 15),
  'easing.pull': easing,
  'easing.turn': easing,
  'easing.open': easing,
  'easing.drop': easing,
  'easing.rise': easing,
  'easing.swing': easing,
  'easing.pendulum': easing,
} as const satisfies Record<string, TokenSpec>

type Schema = typeof tokenSchema
export type TokenName = keyof Schema

type ValueOf<S extends TokenSpec> = S extends { type: 'number' }
  ? number
  : S extends { type: 'spring' }
    ? Spring
    : S extends { type: 'easing' }
      ? Easing
      : string

export type Tokens = { readonly [Name in TokenName]: ValueOf<Schema[Name]> }

export interface Design {
  readonly name: string
  readonly tokens: Tokens
}
