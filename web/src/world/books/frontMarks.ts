import type { BookView } from 'art-library-client'
import { Color } from 'three'
import { tokens } from '../../design/design.ts'
import { FRONT_MARKS } from './bookForm.ts'
import { createPlate } from './caseGeometry.ts'
import type { ItemBox, ItemSize, PartOfItem, PartOfKind } from './itemKind.ts'
import type { Sticker } from './paintSpine.ts'

/** The two marks of the user on the front of an item that shows it (P-162). */
export interface FrontMarks {
  /** The place of the status cloth. It hangs over the upper end of the front, and the item itself has it as a part. */
  cloth: (item: BookView, size: ItemSize) => ItemBox
  /** The left lower corner of the sticker with the rating: its height, and its distance from the edge with the title. */
  sticker: (item: BookView, size: ItemSize) => { y: number; across: number }
  /** The sticker on the edge. The front shows the same print larger. */
  printed: (item: BookView) => Pick<Sticker, 'width' | 'height'>
  /** The left upper corner of the sticker on the print of the edge, from the one of the print. */
  printedAt: (item: BookView) => { x: number; y: number }
  /** The radius of the round corners of the sticker. */
  corner: number
}

/** The front has more space than an edge, so the sticker is larger there. */
export const FRONT_STICKER_MM = FRONT_MARKS.sticker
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

/** The place of the sticker in the print of the edge. */
function printOfSticker(item: BookView, marks: FrontMarks) {
  const { width, height } = marks.printed(item)
  return { ...marks.printedAt(item), width, height }
}

/** The sticker with the rating. As the print of the front, it is on the front all the time, whether the reader sees it or not. */
export const frontSticker = (marks: FrontMarks): PartOfKind => ({
  name: 'sticker on the front',
  createGeometry: createPlate,
  triangles: 10,
  materialOf: ({ sticker }) => sticker,
  printOf: (item) => printOfSticker(item, marks),
  of: (item, size) => (item.shelfRating ? { ...partIn(stickerBox(item, size, marks), paper), shares: [marks.corner, 0] } : null),
})

/** The places of the marks, for `ItemKind.marksOf`. */
export const frontMarksOf = (item: BookView, size: ItemSize, marks: FrontMarks) => ({
  status: item.ribbon ? marks.cloth(item, size) : null,
  rating: item.shelfRating ? stickerBox(item, size, marks) : null,
})
