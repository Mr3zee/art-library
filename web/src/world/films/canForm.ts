import type { ItemBox, ItemSize } from '../books/itemBox.ts'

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
 * The places on the band, in millimeters along the rim. 0 is the front of the can, and a positive number is below it. The text and the picture stay
 * in 163 mm. `year` and `rating` are the middles of two squares, which turn on a can that lies on its side.
 */
export const BAND = { picture: { from: -83, to: -54 }, title: { from: -51, to: 38 }, rule: 40, year: 48, yearHalf: 7.4, rating: 68, ratingHalf: 12.4 } as const
/** The poster in the middle of the lid, in millimeters. */
export const POSTER = { width: 96, height: 144 } as const

/**
 * The can has 40 sides on a board: 156 triangles. The front of a standing can needs the most of them, and the back enough of them that a can that
 * shows its lid is round.
 */
export const SHELF_FACES = { front: 24, back: 16 } as const
/** The can in front of the reader is about three times as large as on the shelf. */
export const HAND_FACES = { front: 48, back: 48 } as const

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

/** The stand of a can that shows its lid: a low cradle and one support behind the can. */
export const STAND: ItemBox = [[-5, -4, -128], [4, 60, -56]]
