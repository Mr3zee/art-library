import type { BookView } from 'art-library-client'
import { Color, type Material } from 'three'
import { tokens } from '../../design/design.ts'
import type { Materials } from '../materials/materials.ts'
import { bindingOf, chance, clothColor, ribbonColor, ribbonLength, wearOf } from './bookStyle.ts'
import { FRONT_MARKS } from './bookForm.ts'
import { createBlock, createCase, createFrontRibbon, createHeadRibbon, TRIANGLES } from './bookGeometry.ts'
import { boardOf, CURVE, OVERHANG_MM, type Binding } from './caseGeometry.ts'
import type { PartOfKind } from './itemKind.ts'
import { FRONT_STICKER_MM, frontParts, type FrontMarks } from './frontMarks.ts'
import { isGilded, stickerOf } from './paintSpine.ts'

const variationOf = ({ variation }: BookView) => variation / 10_000

export const ribbonWidth = (book: BookView): number => Math.min(tokens['size.ribbon'], book.thicknessMm * 0.5)

/** The place of the ribbon on the head of the spine. */
export const ribbonPlace = (book: BookView): number => (book.thicknessMm - ribbonWidth(book)) * (0.5 + (chance(book, 8) - 0.5) * 0.3)

/** The space below the ribbon of a lying book, for `bookSize.z` of the ribbon: it is less than 1, because the shader and the check of the picture know a ribbon by it. */
const roomBelow = (book: BookView): number => Math.min(0.99, Math.max(0.01, ribbonPlace(book) / 100))

/** The ribbon goes over the raised bands of a leather spine. */
export const ribbonOut = (book: BookView): number => (bindingOf(book) === 'LEATHER' ? 1.1 : 0)

/** The instance of the ribbon on the spine. */
export const headRibbon = (book: BookView) => ({ size: [ribbonWidth(book), ribbonLength(book), roomBelow(book)] as const, threads: variationOf(book) })

/** The marks of the user on the case, for their shadows, see `createCoverMaterial`. */
export const marksOnCase = (book: BookView): readonly [number, number] => [(book.ribbon ? ribbonPlace(book) : 0) + (book.shelfRating ? 100 : 0), book.ribbon ? ribbonLength(book) : 0]

const caseOf = (binding: Binding, triangles: number, materialOf: (materials: Materials) => Material): PartOfKind => ({
  name: `case ${binding}`,
  createGeometry: () => createCase(binding, 'whole'),
  triangles,
  materialOf,
  hasPictures: true,
  of: (book, { thickness, height, depth }) => bindingOf(book) !== binding ? null : {
    size: [thickness, height, depth],
    offset: [0, 0, 0],
    color: clothColor(book, new Color()),
    traits: [variationOf(book), wearOf(book), isGilded(book) ? 1 : 0],
    shares: marksOnCase(book),
  },
})

const { ribbon: FRONT_RIBBON_MM, fromEdge: FROM_EDGE_MM } = FRONT_MARKS

/** The marks on the front of a book that shows it. */
export const frontMarks: FrontMarks = {
  cloth: (book, { thickness, height, depth }) => {
    const right = -depth + FROM_EDGE_MM + (FRONT_STICKER_MM - FRONT_RIBBON_MM) / 2
    return [[thickness, height - ribbonLength(book), right], [thickness + 0.7, height + 0.6, right + FRONT_RIBBON_MM]]
  },
  sticker: (_, { depth }) => ({ y: FRONT_MARKS.foot, across: depth - FROM_EDGE_MM - FRONT_STICKER_MM }),
  printed: stickerOf,
  printedAt: (book) => {
    const { bottom, width, height } = stickerOf(book)
    return { x: (book.thicknessMm - width) / 2, y: book.heightMm - bottom - height }
  },
  soft: { createCloth: createFrontRibbon, triangles: TRIANGLES.frontRibbon, corner: 1.6 },
}

/** A book is its case with the block of its pages, and the ribbon of its status. */
export const bookParts: readonly PartOfKind[] = [
  caseOf('CLOTH', TRIANGLES.CLOTH, ({ cover }) => cover.CLOTH),
  caseOf('PAPER', TRIANGLES.PAPER, ({ cover }) => cover.PAPER),
  caseOf('LEATHER', TRIANGLES.LEATHER, ({ cover }) => cover.LEATHER),
  {
    name: 'pages',
    createGeometry: createBlock,
    triangles: TRIANGLES.block,
    materialOf: ({ pages }) => pages,
    of: (book, { thickness, height, depth }) => {
      const binding = bindingOf(book)
      const [board, overhang, spine] = [boardOf(binding, thickness), OVERHANG_MM[binding], CURVE[binding] * thickness + 1]
      return { size: [thickness - 2 * board, height - 2 * overhang, depth - overhang - spine], offset: [board, overhang, -CURVE[binding] * thickness - 1], traits: [variationOf(book), binding === 'PAPER' ? 1 : 0, 0] }
    },
  },
  {
    name: 'ribbon',
    createGeometry: createHeadRibbon,
    triangles: TRIANGLES.headRibbon,
    materialOf: ({ ribbon }) => ribbon,
    isCloth: true,
    shownOn: 'edge',
    of: (book, { height }) => {
      const color = ribbonColor(book, new Color())
      const { size, threads } = headRibbon(book)
      return color && { size, offset: [ribbonPlace(book), height, ribbonOut(book)], color, traits: [threads, 0, 0] }
    },
  },
  ...frontParts(frontMarks),
]
