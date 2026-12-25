import type { BookView } from 'art-library-client'
import { Color, type Material } from 'three'
import { tokens } from '../../design/design.ts'
import type { Materials } from '../materials/materials.ts'
import { bindingOf, chance, clothColor, ribbonColor, ribbonLength, wearOf } from './bookStyle.ts'
import { BOARD_MM, createCase, createPages, createRibbon, CURVE, OVERHANG_MM, type Binding } from './caseGeometry.ts'
import type { PartOfKind } from './itemKind.ts'
import { isGilded } from './paintSpine.ts'

/** The ribbon of a closed book bends from its upper end. */
export const HEAD_STIFFNESS = 2

const variationOf = ({ variation }: BookView) => variation / 10_000

export const ribbonWidth = (book: BookView): number => Math.min(tokens['size.ribbon'], book.thicknessMm * 0.5)

/** The place of the ribbon on the head of the spine. */
export const ribbonPlace = (book: BookView): number => (book.thicknessMm - ribbonWidth(book)) * (0.5 + (chance(book, 8) - 0.5) * 0.3)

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
  },
})

/** A book is its case with the block of its pages, and the ribbon of its status. */
export const bookParts: readonly PartOfKind[] = [
  caseOf('CLOTH', 504, ({ cover }) => cover.CLOTH),
  caseOf('PAPER', 360, ({ cover }) => cover.PAPER),
  caseOf('LEATHER', 1848, ({ cover }) => cover.LEATHER),
  {
    name: 'pages',
    createGeometry: createPages,
    triangles: 10,
    materialOf: ({ pages }) => pages,
    of: (book, { thickness, height, depth }) => {
      const binding = bindingOf(book)
      const [board, overhang, spine] = [BOARD_MM[binding], OVERHANG_MM[binding], CURVE[binding] * thickness + 1]
      return { size: [thickness - 2 * board, height - 2 * overhang, depth - overhang - spine], offset: [board, overhang, -CURVE[binding] * thickness - 1], traits: [variationOf(book), 0, 0] }
    },
  },
  {
    name: 'ribbon',
    createGeometry: createRibbon,
    triangles: 16,
    materialOf: ({ ribbon }) => ribbon,
    isCloth: true,
    of: (book, { height }) => {
      const color = ribbonColor(book, new Color())
      return color && { size: [ribbonWidth(book), ribbonLength(book), 1], offset: [ribbonPlace(book), height, 0], color, traits: [HEAD_STIFFNESS, 0, 0] }
    },
  },
]
