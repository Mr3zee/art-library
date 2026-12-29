import type { BookView } from 'art-library-client'
import type { ItemBox, ItemSize } from '../books/itemBox.ts'

/** The outside of a travel case, in millimeters. The client gives its size (`caseLook` in `shared/client`), and nothing stands out of it. */

/** A case is higher than a can. */
export const isCaseSize = ({ height }: Pick<ItemSize, 'height'>) => height > 184

/** The leather is inside of the size, because the strap and the metal are on it. */
export const LEATHER = { side: 0.9, end: 0.5, front: 1.6, round: 3.2 } as const
/** The metal on each corner. */
export const CORNER_MM = 14
/** The radius of the corner of a plate that looks to the middle of the case. */
export const PLATE_ROUND_MM = 5
/** The strap goes around the case below the upper corners. It has the color of the status. */
export const STRAP = { from: 171, to: 184, front: 1.15, thick: 0.45 } as const
/** The barrel of the hinge below the opening of the case. The closed front wall hides it. */
export const HINGE = { radius: 2, up: 2.6, back: 9.2, side: 11, knuckle: 21 } as const
export const BUCKLE = { width: 17, height: 17, front: 0.1 } as const
/** The printed paper on the front, with its thin metal frame. */
export const PANEL = { side: 1.5, from: 11, to: 167, front: 1, frame: 1 } as const
/** The poster on the side. The reader sees it when the case shows its front. */
export const SIDE_POSTER = { from: 14, to: 164, width: 100, out: 0.3 } as const
/** The front wall is this thick. It opens to the reader and is the lid then. */
export const FRONT_WALL_MM = 10
/** The walls of the open case beside and below the cans. */
export const CASE_WALL_MM = 6
/** The inner side of the front wall: a flat tray for the strip. */
export const TRAY = { wall: 1.6, depth: 6 } as const

/** A case for fewer cans has one buckle, and the other ones have two, also while they are folded. So the buckles stay when a case folds. */
const TWO_BUCKLES_FROM = 8
/** The place of the two buckles, as a share of the width. The number of `bucklesOf` is a part of `traits`, see `frontTrait`. With 0, both lie in the middle and look like one. */
export const BUCKLE_SHARE = 0.3
const bucklesOf = (cans: number): 0 | 1 => (cans >= TWO_BUCKLES_FROM ? 1 : 0)

/** A case with more cans folds to the width of this number of cans, see `MOST_CANS_FOLDED` in `shared/client`. */
const MOST_CANS_FOLDED = 5
const canFold = (cans: number) => cans > MOST_CANS_FOLDED

/**
 * The second number of `traits`: the buckles, and 2 more for a print of a case that can fold.
 *
 * @param cans the cans in the case
 * @param printed the cans that the print on the front counts. Only a folded case of a long series has more of them than cans.
 */
export const frontTrait = (cans: number, printed = cans) => bucklesOf(cans) + (canFold(printed) ? 2 : 0)

export const panelSize = (thickness: number) => ({ width: thickness - 2 * PANEL.side, height: PANEL.to - PANEL.from })

/** The place of the poster on the panel: a strip at the top of a narrow case, whose title is turned and needs the height, a wide picture at the top, or the left part of a wide case.
 * The front of a folded case shows the complete poster, as a paper of its own with the paper of the front around it. */
export const PICTURE = {
  narrow: { below: 75, height: 22 },
  folded: { below: 110, top: 4.5, width: 44, height: 66 },
  middle: { below: 170, height: 60 },
  wide: { share: 0.44 },
} as const

/** @param cans the cans that the print counts @returns the distance from the upper edge of the panel, and the size */
export function pictureOf(width: number, cans: number): { top: number; width: number; height: number } {
  const { folded } = PICTURE
  if (canFold(cans) && width < folded.below) return { top: folded.top, width: folded.width, height: folded.height }
  const { height } = panelSize(0)
  if (width < PICTURE.narrow.below) return { top: 0, width, height: PICTURE.narrow.height }
  if (width < PICTURE.middle.below) return { top: 0, width, height: PICTURE.middle.height }
  return { top: 0, width: width * PICTURE.wide.share, height }
}

/** The width of the picture on the front of a case divided by its height. `null` for a film, and for a case whose front shows the complete poster. */
export const frontRatioOf = ({ case: look, thicknessMm }: Pick<BookView, 'case' | 'thicknessMm'>): number | null => (look ? frontRatioAt(thicknessMm, look.cans.length) : null)

/** The same for a case of this width. */
export function frontRatioAt(thickness: number, cans: number): number | null {
  const panel = panelSize(thickness)
  if (canFold(cans) && panel.width < PICTURE.folded.below) return null
  const { width, height } = pictureOf(panel.width, cans)
  return width / height
}

export const caseBoxes = ({ thickness, height, depth }: ItemSize): readonly ItemBox[] => [[[0, 0, -depth], [thickness, height, 0]]]

export const strapBox = ({ thickness }: ItemSize): ItemBox => [[0, STRAP.from, -STRAP.front - 1], [thickness, STRAP.to, 0]]
export const strapOnSide = ({ thickness, depth }: ItemSize): ItemBox => [[thickness - 1, STRAP.from, -depth], [thickness, STRAP.to, 0]]
