import type { BookView } from 'art-library-client'
import { Color } from 'three'
import { tokens } from '../../design/design.ts'
import { ribbonColor } from './bookStyle.ts'
import { createPlate } from './caseGeometry.ts'
import type { ItemBox, ItemSize, PartOfItem, PartOfKind } from './itemKind.ts'
import type { Sticker } from './paintSpine.ts'

/** The two marks of the user on the front of an item that shows it (P-162). The ones on its edge are out of the view then. */
export interface FrontMarks {
  /** The status cloth. It hangs over the upper end of the front. */
  cloth: (item: BookView, size: ItemSize) => ItemBox
  /** The left lower corner of the sticker with the rating: its height, and its distance from the edge with the title. */
  sticker: (item: BookView, size: ItemSize) => { y: number; across: number }
  /** The sticker on the edge. The front shows the same print larger. */
  printed: (item: BookView) => Pick<Sticker, 'width' | 'height'>
  /** The upper edge of the sticker on the print of the edge, from the upper end of the print. */
  printedAt: (item: BookView) => number
}

/** The front has more space than an edge, so the sticker is larger there. */
export const FRONT_STICKER_MM = 19
const STICKER_THICK_MM = 0.4
const paper = new Color(tokens['color.paper.light'])

/** The sticker on the front. */
function stickerBox(item: BookView, size: ItemSize, marks: FrontMarks): ItemBox {
  const { y, across } = marks.sticker(item, size)
  const { width, height } = marks.printed(item)
  return [[size.thickness, y, -across - FRONT_STICKER_MM], [size.thickness + STICKER_THICK_MM, y + (FRONT_STICKER_MM * height) / width, -across]]
}

const partIn = ([low, high]: ItemBox, color: Color): PartOfItem => ({
  size: [high[0] - low[0], high[1] - low[1], high[2] - low[2]],
  offset: [low[0], low[1], high[2]],
  color,
  traits: [0.5, 0, 0],
})

export function frontParts(marks: FrontMarks): readonly PartOfKind[] {
  return [
    {
      name: 'cloth on the front',
      createGeometry: createPlate,
      triangles: 10,
      materialOf: ({ cover }) => cover.CLOTH,
      shownOn: 'front',
      of: (item, size) => {
        const color = ribbonColor(item, new Color())
        return color && partIn(marks.cloth(item, size), color)
      },
    },
    {
      name: 'sticker on the front',
      createGeometry: createPlate,
      triangles: 10,
      materialOf: ({ sticker }) => sticker,
      shownOn: 'front',
      printOf: (item) => {
        const { width, height } = marks.printed(item)
        return { x: (item.thicknessMm - width) / 2, y: marks.printedAt(item), width, height }
      },
      of: (item, size) => (item.shelfRating ? partIn(stickerBox(item, size, marks), paper) : null),
    },
  ]
}

/** The places of the marks, for `ItemKind.marksOf`. */
export const frontMarksOf = (item: BookView, size: ItemSize, marks: FrontMarks) => ({
  status: item.ribbon ? marks.cloth(item, size) : null,
  rating: item.shelfRating ? stickerBox(item, size, marks) : null,
})
