/**
 * The type and the range of each design token. A design (`*.design.json`) has a value for each token.
 *
 * - `color`: `#rrggbb`. The color of a light can't be darker than its minimum, because a black light makes a black room.
 * - `number`: a number in [min, max]. `mm` is a millimeter of the room.
 * - `font`: one of the self-hosted families in `fonts.ts`.
 * - `spring`: a spring. The duration is the time until the object looks settled.
 */
export type TokenSpec =
  | { type: 'color'; minLuminance?: number }
  | { type: 'number'; unit: Unit; min: number; max: number }
  | { type: 'font' }
  | { type: 'spring'; maxDuration: number; maxBounce: number }

export type Unit = 'mm' | 'px' | 'ms' | 'deg' | 'hz' | 'ratio'

export interface Spring {
  duration: number
  bounce: number
}

const color = { type: 'color' } as const
const lightColor = (minLuminance: number) => ({ type: 'color', minLuminance }) as const
const font = { type: 'font' } as const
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
  /** The wallpaper and the painted boards in the room of a friend. */
  'color.wall.friend': color,
  'color.wall.friend-dark': color,
  'color.floor.base': color,
  'color.brass.base': color,
  'color.brass.dark': color,
  'color.paper.light': color,
  'color.paper.base': color,
  'color.paper.dark': color,
  'color.paper.rule': color,
  'color.paper.margin': color,
  'color.pages.base': color,
  'color.shade.base': color,
  'color.feather.light': color,
  'color.feather.base': color,
  'color.feather.dark': color,
  'color.rubber': color,
  /** The rubber that takes the ink of a crossed-out line away, with its paper sleeve and its crumbs. */
  'color.eraser.base': color,
  'color.eraser.sleeve': color,
  'color.eraser.crumb': color,
  'color.cord': color,
  'color.paper.card': color,
  'color.paper.slip': color,
  /** The own writing paper of the reader, for the private note. It isn't the paper of the library. */
  'color.paper.note': color,
  'color.crate': color,
  'color.twine': color,
  'color.pad.felt': color,
  'color.pad.tin': color,
  'color.pad.steel': color,
  'color.leather.light': color,
  /**
   * The strongest color of a cloth or leather spine, as the chroma of OKLCH. A dye can't be as strong as a screen. A printed cover keeps its color.
   * With 0.4, no color changes.
   */
  'color.cloth.max-chroma': number('ratio', 0, 0.4),
  'color.placeholder.cloth': color,
  'color.placeholder.text': color,
  // Inks.
  'color.ink.print': color,
  'color.ink.faded': color,
  'color.ink.pen': color,
  'color.ink.stamp': color,
  /** The notes that the app writes on paper: hints and problems. */
  'color.ink.pencil': color,
  'color.ink.gold': color,
  /** The same inks with the lamp off. The page is darker then, so its inks are nearly black. */
  'color.night-ink.print': color,
  'color.night-ink.faded': color,
  'color.night-ink.pen': color,
  'color.night-ink.stamp': color,
  'color.night-ink.pencil': color,
  'color.night-paper.rule': color,
  'color.night-paper.margin': color,
  'color.headband.light': color,
  'color.headband.dark': color,
  // The ribbon of each built-in status.
  'color.ribbon.not_started': color,
  'color.ribbon.in_progress': color,
  'color.ribbon.finished': color,
  'color.ribbon.postponed': color,
  'color.ribbon.dropped': color,
  // Only a series has this status.
  'color.ribbon.waiting': color,
  // Light.
  'color.light': lightColor(0.4),
  /** The light of the bulb while it cools down. */
  'color.ember': color,
  /** The light of the night, when the lamp is off. */
  'color.moon': lightColor(0.2),
  'color.night': color,
  'color.shadow': color,
  'color.dusk': color,
  'color.bounce': color,
  'color.focus': color,
  'light.glow': number('ratio', 0, 0.8),
  'light.reading-dim': number('ratio', 0.3, 0.95),
  /** How much darker the room behind the front desk is by day, from 0 to 1. The desk has its own lamp. */
  'light.desk-dim': number('ratio', 0, 0.8),
  'light.no-room': number('ratio', 0.5, 0.9),
  'light.bounce': number('ratio', 0, 0.6),
  'light.sway': number('mm', 0, 80),

  /**
   * The brightness of the lamp on the middle of the bookcase, and of the light from the room around it. With all minimums
   * together, a reader can still read the spines, also at night.
   */
  'light.lamp': number('ratio', 2.4, 8),
  'light.environment': number('ratio', 0.4, 1.5),
  'light.moon': number('ratio', 0.6, 3),
  'light.night': number('ratio', 0.2, 1.5),
  /** The brightness of a page in front of the reader with the lamp on, in parts of the color of its paper. A page where the lamp is weak has almost as much. */
  'light.day-page': number('ratio', 0.75, 1),
  /** The least brightness of a page in front of the reader with the lamp off, in parts of the color of its paper. */
  'light.night-page': number('ratio', 0.24, 0.6),
  'light.exposure': number('ratio', 0.75, 2),
  /** The light of the parts of the lamp itself: the bulb, the inner side and the rim of the shade, and the air around it. */
  'light.bulb': number('ratio', 1, 12),
  'light.shade-inside': number('ratio', 0.1, 3),
  'light.shade-rim': number('ratio', 0, 1.5),
  'light.halo': number('ratio', 0, 1),
  /** The place of the light in front of the bookcase, in parts of the width of the view. Its height is the rim of the shade. */
  'light.lamp-distance': number('ratio', 0.4, 1.2),

  // Physical materials. A design can't make a mirror: a roughness has a lower limit.
  'material.cloth.roughness': number('ratio', 0.6, 1),
  'material.cloth.sheen': number('ratio', 0, 1),
  'material.leather.roughness': number('ratio', 0.3, 0.9),
  'material.jacket.roughness': number('ratio', 0.25, 0.9),
  /** The strength of the reflection on a paper jacket. With 1, it is as strong as on plastic, and it covers the print. */
  'material.jacket.shine': number('ratio', 0, 1),
  'material.wood.roughness': number('ratio', 0.3, 1),
  'material.floor.roughness': number('ratio', 0.2, 1),
  'material.brass.roughness': number('ratio', 0.15, 0.7),
  'material.foil.roughness': number('ratio', 0.2, 0.7),
  'material.foil.metalness': number('ratio', 0, 0.9),
  'material.enamel.roughness': number('ratio', 0.1, 0.8),
  'material.cloth.sheen-roughness': number('ratio', 0.3, 1),
  /** The letters and the lines on a spine, except for the gold. The ink is matt, so the light on the cover doesn't cut them. */
  'material.spine-ink.roughness': number('ratio', 0.6, 1),
  'material.cover.roughness': number('ratio', 0.25, 0.9),
  'material.ribbon.roughness': number('ratio', 0.25, 1),
  'material.crate.roughness': number('ratio', 0.5, 1),
  'material.tin.roughness': number('ratio', 0.25, 0.9),
  'material.pages.roughness': number('ratio', 0.6, 1),
  'material.paper.roughness': number('ratio', 0.6, 1),
  'material.card.roughness': number('ratio', 0.6, 1),
  'material.wallpaper.roughness': number('ratio', 0.6, 1),
  'material.paint.roughness': number('ratio', 0.4, 1),
  'material.brass.metalness': number('ratio', 0.5, 1),
  'material.tarnish.roughness': number('ratio', 0.25, 0.9),
  'material.tarnish.metalness': number('ratio', 0.4, 1),
  'material.enamel.clearcoat': number('ratio', 0, 1),
  'material.enamel.clearcoat-roughness': number('ratio', 0.05, 0.6),
  'material.shade-inside.roughness': number('ratio', 0.3, 1),
  'material.bulb.roughness': number('ratio', 0.1, 1),
  'material.felt.roughness': number('ratio', 0.7, 1),
  'material.feather.roughness': number('ratio', 0.5, 1),
  'material.cord.roughness': number('ratio', 0.6, 1),
  'material.rubber.roughness': number('ratio', 0.5, 1),
  'material.stamp-depth': number('ratio', 0, 1),

  // Textures.
  'texture.oak.strength': number('ratio', 0, 1),
  'texture.oak.figure': number('ratio', 0.002, 0.03),
  'texture.oak.pores': number('ratio', 0, 1),
  'texture.oak.rays': number('ratio', 0, 1),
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
  // The pages of the open book.
  'size.page-text': number('mm', 5, 8),
  'size.page-title': number('mm', 9, 16),
  'size.page-title-long': number('mm', 6, 10),
  'size.page-type': number('mm', 4, 7),
  'size.page-small': number('mm', 3, 5),
  /** No word on a paper in front of the reader is smaller, in a window from 820 pixels on. */
  'size.page-least': number('px', 11, 14),
  'size.page-hand': number('mm', 6, 9),
  'size.page-pencil': number('mm', 5, 8),
  'size.sign-text': number('mm', 9, 18),
  'size.sign-note': number('mm', 9, 15),
  'size.tag-text': number('mm', 8, 14),
  'size.print-text': number('px', 11, 20),
  /** The papers in front of the reader have the same size in each window. */
  'size.slip-width': number('px', 200, 320),
  'size.slip-text': number('px', 16, 28),
  'size.slip-note': number('px', 11, 18),
  'size.slip-height': number('px', 96, 170),
  /** The words in the address book. The smallest of them are 0.86 times as large, and they need 11 pixels. */
  'size.address-text': number('px', 13, 15),
  /** A slip beside the open book can be this narrow. */
  'size.slip-least': number('px', 150, 200),
  'size.near-label': number('px', 200, 340),
  /** The paper tag under the label. A new shelf has a short one, because it has nothing to move or to remove. */
  'size.tag-height': number('px', 120, 200),
  'size.tag-short': number('px', 40, 90),
  'size.tag-gap': number('px', 4, 24),
  'size.tag-inset': number('px', 0, 24),
  /** The distance of the papers from the edge of the window and from other objects. */
  'size.near-margin': number('px', 6, 28),
  /** The free edge at the sides of a plain sheet. With the margin of the card in it, the scrollbar of Safari (16 pixels) covers no control. */
  'size.sheet-edge': number('px', 8, 24),
  /** The index card of the card catalog in front of the reader, and one card of a search result. */
  'size.near-card': number('px', 320, 460),
  'size.near-card-height': number('px', 190, 260),
  'size.near-strip': number('px', 36, 56),
  /** The distance between two printed lines of the index card, and the height of its typed upper line. */
  'size.card-line': number('px', 20, 26),
  'size.card-head': number('px', 28, 40),
  /** The grain of the slip: pixels for one millimeter of its paper. */
  'size.slip-grain': number('ratio', 1.5, 4),

  // The room, in millimeters.
  'size.wall-above': number('mm', 0, 120),
  'size.cornice': number('mm', 12, 70),
  'size.plank': number('mm', 12, 34),
  'size.stile': number('mm', 14, 50),
  'size.base': number('mm', 24, 90),
  'size.floor': number('mm', 12, 80),
  'size.board-depth': number('mm', 170, 280),
  'size.headroom': number('mm', 6, 50),
  'size.margin': number('mm', 8, 60),
  'size.aisle': number('mm', 70, 200),
  'size.setback': number('mm', 4, 24),
  'size.misalignment': number('mm', 0, 12),
  'size.ribbon': number('mm', 3, 8),
  'size.ribbon-drop': number('mm', 12, 40),
  'size.label-width': number('mm', 50, 130),
  'size.duster': number('mm', 110, 240),
  'size.crate-width': number('mm', 90, 200),
  'size.crate-height': number('mm', 60, 130),
  /** The smallest text of a spine on the screen. A narrow window shows one bay instead of smaller texts. */
  'scene.min-spine-text': number('px', 3, 10),
  /** The vertical angle of the lens. A small angle has little distortion. */
  'scene.lens': number('deg', 8, 30),
  'scene.reading-height': number('ratio', 0.5, 0.86),

  // Edges.
  'radius.wood': number('mm', 0, 4),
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
  /** The camera goes near to a thing on the wall, and back. Its target goes there in the time of `near-take`. */
  'motion.near': spring,
  'motion.near-take': number('ms', 200, 2000),
  /** The way from one room to the next one. */
  'motion.way': number('ms', 800, 4000),
  /** The heavy sliding door to the room of a friend, and the same way after a fast load. */
  'motion.door': spring,
  'motion.door-fast': spring,
  /** The travel of the shelves to the next stop. */
  'motion.shelf': spring,
  'motion.swing': spring,
  'motion.ribbon': spring,
  'motion.ribbon-fall': spring,
  /** A paper that comes to the reader. A short spring follows a target that moves for a long time, so the paper has nearly one speed and no slow end. */
  'motion.paper': spring,
  /** The time in which the target of a paper goes to its place, and the same for a paper that a hand draws out from behind other things. */
  'motion.paper-take': number('ms', 200, 1500),
  'motion.drawn-take': number('ms', 200, 2000),
  /** A card goes up or down in the slot of the desk. A push of the reader must win against it. */
  'motion.desk-card': spring,
  /** A hand takes a paper before it moves: the time until the full force. */
  'motion.take': number('ms', 80, 500),
  /** An old label goes into its case, and the card with the question comes out of it. */
  'motion.tuck': spring,
  'motion.tuck-take': number('ms', 200, 1500),
  /** The folded note comes out of its pocket and unfolds. */
  'motion.note': spring,
  /** The brass wheel of the stamp goes to its next face. */
  'motion.wheel': spring,
  /** The spring behind the slot of the television gives way, and it holds the cartridge. */
  'motion.catch': spring,
  'motion.turn': number('ms', 200, 1500),
  'motion.open': number('ms', 200, 1500),
  'motion.light': number('ms', 100, 2000),
  'motion.fade': number('ms', 60, 400),
  /** The stamp gets up beside its pad and takes its ink. */
  'motion.ink': number('ms', 200, 1200),
  /** The time until the stamp hits the paper. */
  'motion.stamp': number('ms', 120, 600),
  /** A line of the library card gets its space, and a removed line is struck through and goes away. */
  'motion.write': number('ms', 100, 600),
  'motion.strike': number('ms', 200, 1400),
  /** One stroke of the rubber along a row. */
  'motion.rub': number('ms', 200, 1200),
  /** A removed book sinks into the crate. */
  'motion.sink': number('ms', 300, 2500),
  /** The way of a new book from the drawer to its place, and the pause between two new books. */
  'motion.emerge': number('ms', 500, 3000),
  'motion.shake': number('ms', 200, 1200),
  'motion.sweep': number('ms', 500, 3000),
  /** The time in which the books of the first load start to slide in. */
  'motion.arrival': number('ms', 0, 2500),
  'motion.lamp': number('ms', 800, 6000),
  /** The shutter of the first picture rolls up. After a fast load, the same motion is shorter. */
  'motion.shutter': number('ms', 500, 1500),
  'motion.shutter-fast': number('ms', 250, 350),
  'motion.figures': number('ms', 1500, 2600),
  'motion.weight': number('ratio', 0, 1.5),
  'motion.sign': number('ms', 2000, 12000),
  'motion.tip': number('deg', 2, 20),
  'motion.cord': number('mm', 2, 30),
  'motion.sway': number('deg', 0, 20),
  'motion.push': number('deg', 0, 6),
  'motion.relax': number('deg', 0, 8),
  'motion.swing-angle': number('deg', 0, 60),
  'motion.lamp-angle': number('deg', 0.5, 14),
  'motion.pages-angle': number('deg', 0, 70),
  'motion.ribbon-angle': number('deg', 0, 20),
  'motion.shake-angle': number('deg', 0, 15),
} as const satisfies Record<string, TokenSpec>

type Schema = typeof tokenSchema
export type TokenName = keyof Schema

type ValueOf<S extends TokenSpec> = S extends { type: 'number' }
  ? number
  : S extends { type: 'spring' }
    ? Spring
    : string

export type Tokens = { readonly [Name in TokenName]: ValueOf<Schema[Name]> }

export interface Design {
  readonly name: string
  readonly tokens: Tokens
}
