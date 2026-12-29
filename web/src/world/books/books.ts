import { getStackRules } from 'art-library-client'
import { t } from '../../texts/texts.ts'
import { createItemMaterials } from '../materials/itemMaterials.ts'
import { bookParts, frontMarks, ribbonPlace, ribbonWidth } from './bookParts.ts'
import { chance, depthOf, ribbonLength, weightOf } from './bookStyle.ts'
import { createItems } from './createItems.ts'
import { drawTitle } from './drawTitle.ts'
import { frontMarksOf } from './frontMarks.ts'
import type { ItemKind, PositionsOfKind } from './itemKind.ts'
import { clearSpine, forgetLines, paintSpine, planSpine, stickerOf } from './paintSpine.ts'
import { wholeBox } from './positions.ts'
import { PulledBook } from './PulledBook.ts'
import { forgetWidths } from './spineLayout.ts'
import { describeBook } from './text.ts'

const stackRules = getStackRules()

const positions: PositionsOfKind = {
  standing: { widthOf: ({ thickness }) => thickness, rise: 0, back: 0, lift: 0, hover: { isTipping: true, out: 9, up: 0 } },
  lying: { widthOf: ({ height }) => height, rise: 0, back: 0, lift: 0, hover: { isTipping: false, out: 9, up: 0 } },
  'face-out': { widthOf: ({ depth }) => depth, rise: 0, back: 0, lift: 0, hover: { isTipping: false, out: 9, up: 0 } },
}

/** The books of the first room. The layout of the client has the same widths, see `ItemPosition.kt` in `shared/client`. */
export const books: ItemKind = {
  name: 'book',
  opensAs: 'book',
  canOpen: () => true,
  sizeOf: (book) => ({ thickness: book.thicknessMm, height: book.heightMm, depth: book.depthMm }),
  weightOf,
  restOf: depthOf,
  positionsOf: () => positions,
  stack: { most: stackRules.most, air: stackRules.airMm },
  ribbon: { lengthOf: ribbonLength, chancesOf: (book) => [chance(book, 21), chance(book, 22)] },
  canLean: true,
  parts: bookParts,
  boxesOf: wholeBox,
  marksOf: (book, size, position) => {
    if (position === 'face-out') return frontMarksOf(book, size, frontMarks)
    const { thickness } = size
    const place = ribbonPlace(book)
    const sticker = book.shelfRating ? stickerOf(book) : null
    return {
      status: book.ribbon ? [[place, -ribbonLength(book), 0], [place + ribbonWidth(book), 0, ribbonLength(book)]] : null,
      rating: sticker && [[(thickness - sticker.width) / 2, sticker.bottom, 0], [(thickness + sticker.width) / 2, sticker.bottom + sticker.height, 0]],
    }
  },
  edge: {
    widest: 80,
    sizeOf: (book) => ({ width: book.thicknessMm, height: book.heightMm }),
    plan: (_, book) => planSpine(book),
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
