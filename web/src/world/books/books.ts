import { t } from '../../texts/texts.ts'
import { createItemMaterials } from '../materials/itemMaterials.ts'
import { bookParts, ribbonPlace, ribbonWidth } from './bookParts.ts'
import { depthOf, drawnWidth, ribbonLength, weightOf } from './bookStyle.ts'
import { createItems } from './createItems.ts'
import { drawTitle } from './drawTitle.ts'
import type { ItemKind } from './itemKind.ts'
import { clearSpine, forgetLines, paintSpine, planSpine, stickerOf } from './paintSpine.ts'
import { wholeBox } from './positions.ts'
import { PulledBook } from './PulledBook.ts'
import { forgetWidths } from './spineLayout.ts'
import { describeBook } from './text.ts'

/** The books of the first room. The layout gives them only the position "standing" today. */
export const books: ItemKind = {
  name: 'book',
  opensAs: 'book',
  canOpen: () => true,
  sizeOf: (book) => ({ thickness: book.thicknessMm, height: book.heightMm, depth: drawnWidth(book) }),
  weightOf,
  restOf: depthOf,
  positions: {
    standing: { widthOf: ({ thickness }) => thickness, rise: 0, back: 0, lift: 0, hover: { isTipping: true, out: 9, up: 0 } },
    lying: { widthOf: ({ height }) => height, rise: 0, back: 0, lift: 0, hover: { isTipping: false, out: 9, up: 0 } },
    'face-out': { widthOf: ({ depth }) => depth, rise: 0, back: 0, lift: 0, hover: { isTipping: false, out: 9, up: 0 } },
  },
  stack: { most: 8, air: 6 },
  canLean: true,
  parts: bookParts,
  boxesOf: wholeBox,
  marksOf: (book, { thickness, height }, position) => {
    const place = ribbonPlace(book)
    const sticker = book.shelfRating && position !== 'face-out' ? stickerOf(book) : null
    return {
      status: book.ribbon ? [[place, height - ribbonLength(book), 0], [place + ribbonWidth(book), height, 2]] : null,
      // The front of a book has no sticker yet.
      rating: sticker && [[(thickness - sticker.width) / 2, sticker.bottom, 0], [(thickness + sticker.width) / 2, sticker.bottom + sticker.height, 0]],
    }
  },
  edge: {
    widest: 80,
    sizeOf: (book) => ({ width: book.thicknessMm, height: book.heightMm }),
    plan: planSpine,
    clear: clearSpine,
    paint: paintSpine,
    forget: () => {
      forgetWidths()
      forgetLines()
    },
  },
  front: { width: 112, height: 168, drawTitle },
  describe: describeBook,
  describeRow: (name, count) => (name === null ? t('shelf.cart.spoken', { count }) : t('shelf.row.spoken', { name, count })),
  sounds: { lift: 'lift', land: 'thud', plunge: 'plunge' },
  createMaterials: createItemMaterials,
  create: (parts) => createItems(books, parts, ({ atlas, covers, field }) => new PulledBook(parts.materials, atlas, covers, field, parts.rig, parts.motor)),
}
