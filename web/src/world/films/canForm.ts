import type { ItemBox, ItemSize } from '../books/itemBox.ts'
import { facetsOf } from '../objects/roundness.ts'

/** The rim of a can around its axis, in millimeters. Its band is a paper strip between the two lips. */
export const LIP_MM = 1.6
/** The lid is this thick: its lip, and nothing of the band. */
export const SEAM_MM = 1.7
/** The wall and the floor of an open can. */
export const WALL_MM = 1.2
/** The band goes this far up and down from the front of the can, as an angle in radians. */
export const BAND_END = 1.02
/** The cloth tape with the color of the status is at the upper end of the band. */
export const TAPE = { angle: 1, half: 0.1 } as const
/**
 * The places on the band, in millimeters along the rim. 0 is the front of the can, and a positive number is below it. `year` and `rating` are the
 * middles of two squares.
 */
export const BAND = { title: { from: -80.8, to: 37 }, rule: 40.6, year: 50.2, yearHalf: 7.4, rating: 73.4, ratingHalf: 12.4 } as const
/**
 * On a can that lies on its side, the year and the rating stand upright, one beside the other. So the year is as long along the rim there as it is wide
 * on a standing can, and the sticker makes space for it. This part of the band begins at `from`, and it has no rule.
 * The numbers are narrower by `narrow`, so they have space at the title and at the sticker.
 */
export const LYING_BAND = { from: 38.6, year: 52.8, yearHalf: 14, narrow: 1.13, rating: 80.6 } as const
/** The cans of the seasons in one case show one poster over all their rims. It has this place, and it isn't narrower than `least`. */
export const SEASON_PICTURE = { from: -84, to: 7, least: 78, top: 0.22 } as const
/** The place of a season's can in its case. It is here and not in `seriesPlan.ts`, because each reader loads the shader of the cans. */
export const SLOT_MM = 19.4
/** The two pressed rings of the lid, in parts of its radius. The lid is flat inside of them, and the label lies there. */
export const RINGS = [0.885, 0.93] as const
/** The printed label in the middle of the lid, in millimeters. Its corners stay inside of the rings. */
export const POSTER = { width: 84, height: 126, corner: 2 } as const
/** The front of the lid is this much lower than its rolled edge. The wall behind it goes into the can and holds the lid. */
export const LID = { recess: 0.8, skirt: 3, inset: 1.5, thick: 0.5 } as const
/** The cloth tape goes from the band over the edge, and this far onto the lid. */
export const TAPE_ON_LID_MM = 25

/** The can on a board is round for a reader who looks near, see `facetsOf`. A can that shows its lid needs as many sides at its back as at its front. */
export const SHELF_FACES = { front: facetsOf(92) / 2, back: facetsOf(92) / 2 } as const
/** The can in front of the reader is about three times as large as on the shelf. */
export const HAND_FACES = { front: 96, back: 96 } as const

/** The heights of the boxes inside of a round can, in parts of its height. */
const LEVELS = [0.011, 0.033, 0.087, 0.185, 0.337, 0.663, 0.815, 0.913, 0.967, 0.989]

/** Boxes inside of the round can, one over the other. So a can in its groove doesn't touch the sides of the groove. */
export function canBoxes({ thickness, height }: ItemSize): readonly ItemBox[] {
  const radius = height / 2
  const halfAt = (y: number) => Math.sqrt(Math.max(0, radius ** 2 - (y - radius) ** 2))
  return LEVELS.slice(1).map((level, index): ItemBox => {
    const [low, high] = [(LEVELS[index] ?? 0) * height, level * height]
    const half = Math.min(halfAt(low), halfAt(high))
    return [[0, low, -radius - half], [thickness, high, -radius + half]]
  })
}

/** The box around a part of the rim, from one angle to another one. An angle of 0 is the front of the can, and a positive one is above it. */
export function rimBox({ height }: ItemSize, from: number, to: number, [left, right]: readonly [number, number]): ItemBox {
  const radius = height / 2
  const [low, high] = [Math.min(from, to), Math.max(from, to)]
  const depthAt = (angle: number) => radius * (Math.cos(angle) - 1)
  const front = low <= 0 && high >= 0 ? 0 : Math.max(depthAt(low), depthAt(high))
  return [[left, radius * (1 + Math.sin(low)), Math.min(depthAt(low), depthAt(high))], [right, radius * (1 + Math.sin(high)), front]]
}

/** The tape on the lid of a can that shows it. The box is the part of the tape that no other thing covers. */
export function lidTape({ thickness, height }: ItemSize): ItemBox {
  const radius = height / 2
  const [half, middle] = [TAPE.half * radius * 0.7, radius - TAPE_ON_LID_MM / 2]
  const [y, z] = [radius + middle * Math.sin(TAPE.angle), -radius + middle * Math.cos(TAPE.angle)]
  return [[thickness, y - half, z - half], [thickness + 0.1, y + half, z + half]]
}

/** A can that shows its lid leans back by this angle, in degrees, and it is this high over its board. */
export const LEAN_BACK = 7
export const STAND_RISE = 7
const SLOPE = (LEAN_BACK * Math.PI) / 180
/** The board below a can that leans back, in the coordinates of the can: the height for a place between its back and its lid. */
export const boardBelow = (x: number) => -(STAND_RISE + x * Math.sin(SLOPE)) / Math.cos(SLOPE)

/** The stand of a can that shows its lid: two rails of bent wire, where the round can lies. The feet below this box reach the board. */
export const STAND: ItemBox = [[-5, -4, -128], [4, 14, -56]]
/** The wire, the distance of the rails from the middle of the can, the round of a bend, and the drops of solder below the middle of a rail. */
export const WIRE = { radius: 1.5, rail: 31, bend: 2, solder: { radius: 2.1, below: 1.5 } } as const
/** The loop below the rails at the lid stands this far behind the lid. */
export const FRONT_FOOT_MM = 5
/** The middle of the wire of the front foot. The board is lower there for a thicker can. */
export const frontFoot = (thickness: number) => boardBelow(thickness - FRONT_FOOT_MM) + WIRE.radius
