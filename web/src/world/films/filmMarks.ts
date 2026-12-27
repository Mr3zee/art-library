import type { BookView } from 'art-library-client'
import { FRONT_STICKER_MM, frontSticker, type FrontMarks } from '../books/frontMarks.ts'
import type { PartOfKind } from '../books/itemKind.ts'
import { BAND, lidTape } from './canForm.ts'
import { canSticker, STICKER_CORNER_MM, STICKER_MM } from './paintBand.ts'
import { stickerOnPanel } from './paintCase.ts'
import { panelSize, strapOnSide } from './travelCaseForm.ts'

/** The front shows the sticker of the edge larger. */
const CORNER_MM = (STICKER_CORNER_MM * FRONT_STICKER_MM) / STICKER_MM

/** The tape goes from the band onto the lid, and the sticker is on the right lower corner of the label, inside of the rings. */
const canMarks: FrontMarks = {
  cloth: (_, size) => lidTape(size),
  sticker: (_, { height }) => ({ y: height * 0.19, across: height * 0.645 }),
  printed: canSticker,
  printedAt: (film) => {
    const { width, height } = canSticker(film)
    return { x: (film.thicknessMm - width) / 2, y: film.heightMm / 2 + BAND.rating - height / 2 }
  },
  corner: CORNER_MM,
}

/** The strap goes around a travel case, so its front needs no cloth of its own. The sticker is on the lower corner of the poster. */
const caseMarks: FrontMarks = {
  cloth: (_, size) => strapOnSide(size),
  sticker: () => ({ y: 20, across: 119 }),
  printed: stickerOnPanel,
  // The year can be at the left of it, so it isn't in the middle.
  printedAt: stickerOnPanel,
  corner: CORNER_MM,
}
const marksOnFront = (item: BookView) => (item.case ? caseMarks : canMarks)

/** The marks on the front of a can or of a travel case. */
export const filmMarks: FrontMarks = {
  cloth: (item, size) => marksOnFront(item).cloth(item, size),
  sticker: (item, size) => marksOnFront(item).sticker(item, size),
  printed: (item) => marksOnFront(item).printed(item),
  printedAt: (item) => marksOnFront(item).printedAt(item),
  corner: CORNER_MM,
}

/** The sticker with the rating on the front of a can or of a travel case. The one in the hand has it too, see `HandSticker`. */
export const filmSticker: PartOfKind = { ...frontSticker(filmMarks), isOnlyWithFront: true }

/** The size of the print on the edge, in millimeters. */
export const edgeSize = (film: BookView) => (film.case ? panelSize(film.thicknessMm) : { width: film.thicknessMm, height: film.heightMm })
