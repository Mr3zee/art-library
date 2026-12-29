import { BEFORE_CRATE_MM } from './books/shuffle.ts'

/**
 * The depths in front of the furniture, from the back to the reader. The reading wheel of the films stands furthest in front: at rest, its trays come up to
 * 326, and the teeth of its rim up to 352. `wheelForm.test.ts` compares both wheels with these planes. In a turn, the trays come up to 389. The wheel
 * doesn't turn while something is open in front of the reader.
 */
const WHEEL_MM = 352

/** The shade that makes the room dark behind an open thing. */
export const VEIL_Z = WHEEL_MM + 5
/** The back of an open thing. */
export const TABLE_Z = VEIL_Z + 6
/** The pages of the open book, and the front of an open case or can. The thickest things fit between this plane and `TABLE_Z`. */
export const READING_Z = TABLE_Z + 164
/**
 * The lights of the room come so far to the reader with an open thing. So the thing has the same place in the light as in a room without a wheel, where its pages
 * were at a depth of 250. Without this, it would be so near to the light that its rays go past the picture of the light and of the shadows, or into the part of
 * it that lights the walls beside the room.
 */
export const LIGHT_COMES_MM = READING_Z - 250
/** The tools and the papers that touch the pages. */
export const PAGE_Z = READING_Z + 8
/** The card of the ribbon. */
export const RIBBON_CARD_Z = READING_Z + 13
/** A card from the pocket of the open book in the hand: in front of the pages, and behind the slip. */
export const POCKET_CARD_Z = READING_Z + 80
/** A letter in the hand, in front of a leaf of the address book that turns, and behind the slip. */
export const LETTER_Z = READING_Z + 540
/** The name of a shelf in front of the reader. */
export const LABEL_Z = VEIL_Z + 16
/** A paper behind this depth is where the books move: an index card at the doors, or a label in front of the reader. */
export const LOW_Z = LABEL_Z + 10

/**
 * The depth that the back of a thing keeps while it turns to the reader. It gets larger, so it goes in front of the crate at once and in front of a wheel
 * before it is wide enough to reach it.
 *
 * @param near the depth in front of its own board
 * @param turn from 0 to 1 at the end of the way
 */
export const clearInTurn = (near: number, turn: number) => Math.max(near, near + (BEFORE_CRATE_MM - near) * Math.min(1, turn * 8), near + (VEIL_Z - near) * Math.min(1, turn * 3))
