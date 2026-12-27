import { BufferAttribute, type BufferGeometry } from 'three'
import { LiveForm, type Patch } from '../objects/LiveForm.ts'

/** The feet of the folded card are this far apart, so it stands on the bookcase behind the front edge, also when it is high. */
const FOOT_MM = 17.6
const THICKNESS = 0.7
/** The radius of the fold, on its outer side. Thick paper can't make a sharp one. */
export const FOLD = 1.5
/** Just below the upper edge of the picture, so the paper beside it in the texture doesn't show. */
const BLANK = 0.995
/** The points of the round fold. */
const ROUND = 11

/** The angle of each half to the vertical. */
export const leanOf = (height: number) => Math.asin((FOOT_MM / 2 - FOLD) / height)

/** The length of the paper from the front foot to the end of the fold. */
export const pictureHeightOf = (height: number) => height + FOLD * (Math.PI - 2 * leanOf(height))

/** The part of a texture with the words of the card: its left lower corner and its size, from 0 to 1. */
type PictureRect = readonly [x: number, y: number, width: number, height: number]

/**
 * One sheet that is folded over: up at the front, around, and down at the back. Its feet stand at y = 0, and its middle is the origin.
 *
 * The words are a print on this sheet, so the card is one paper with one material. The picture begins at the front foot. Above its end, the paper
 * has the color of the upper edge of the picture, so this edge has to be blank.
 *
 * @param picture the place of the picture in the texture, and the part of the card that it covers, in millimeters from the front foot
 */
export function buildTent(width: number, height: number, picture: { rect: PictureRect; length: number } = { rect: [0, 0, 1, 1], length: height }): BufferGeometry {
  const lean = leanOf(height)
  /** The middle of the round fold. */
  const top = height * Math.cos(lean) - FOLD * Math.sin(lean)
  const last = ROUND + 1
  /** The way over the card. @param inside how far the line is below the outer side */
  const over = (row: number, inside: number) => {
    const radius = FOLD - inside
    const turn = lean + (Math.PI - 2 * lean) * (Math.min(ROUND - 1, Math.max(0, row - 1)) / (ROUND - 1))
    const [y, z] = [top + radius * Math.sin(turn), radius * Math.cos(turn)]
    if (row > 0 && row < last) return { y, z }
    // From the end of the fold, straight down to the foot.
    return { y: 0, z: z + Math.sign(z) * y * Math.tan(lean) }
  }
  /** The paper is pressed where the fold begins, and the round top catches the light. */
  const creased = (row: number) => (row < 2 ? 1 : row === 2 ? 0.93 : 1.05)
  const side = (inside: number, tint: number, out: number): Patch => ({
    columns: 2, rows: last + 1, out: [0, out, 0],
    at: (column, row, spot) => Object.assign(spot, { x: (column - 0.5) * width, ...over(row, inside), tint: inside === 0 ? tint * creased(row) : tint }),
  })
  const cut = (x: number): Patch => ({
    columns: last + 1, rows: 2, out: [x, 0, 0],
    at: (column, row, spot) => Object.assign(spot, { x: (x * width) / 2, ...over(column, row * THICKNESS), tint: 0.84 }),
  })
  const { geometry } = new LiveForm([side(0, 1, 1), side(THICKNESS, 0.72, -1), cut(-1), cut(1)])
  const { rect: [left, low, wide, high], length } = picture
  const inOuterSide = 2 * (last + 1)
  // Each point has its own place in the picture, so the pattern of the paper keeps its size. The inner side and the cut edges are blank.
  const places = Array.from({ length: geometry.getAttribute('position').count }, (_, index) => {
    const row = Math.floor(index / 2)
    const way = row === 0 ? 0 : height + FOLD * (Math.PI - 2 * lean) * (Math.min(ROUND - 1, row - 1) / (ROUND - 1))
    return index < inOuterSide ? [left + (index % 2) * wide, low + Math.min(BLANK, way / length) * high, 0, 0] : [left + wide / 2, low + BLANK * high, 0, 0]
  })
  geometry.setAttribute('pictureRect', new BufferAttribute(new Float32Array(places.flat()), 4))
  return geometry
}
