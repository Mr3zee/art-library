import { createItemMaterials } from '../materials/itemMaterials.ts'
import { BookField } from './BookField.ts'
import { CoverShelf } from './CoverShelf.ts'
import type { ItemKind } from './itemKind.ts'
import { forgetLines, planSpine } from './paintSpine.ts'
import { PulledBook } from './PulledBook.ts'
import { SpineAtlas } from './SpineAtlas.ts'
import { forgetWidths } from './spineLayout.ts'

export const books: ItemKind = {
  name: 'book',
  createMaterials: createItemMaterials,
  create: ({ renderer, materials, motor, rig, room }) => {
    const atlas = new SpineAtlas(renderer)
    const covers = new CoverShelf(renderer)
    const field = new BookField(materials, atlas, covers, motor, room.row, { bookcase: room.bays, cart: [{ left: room.cart.boardLeft, right: room.cart.boardLeft + room.cart.boardWidth }] })
    return {
      atlas,
      covers,
      field,
      pulled: new PulledBook(materials, atlas, covers, field, rig, motor),
      planText: planSpine,
      forgetFonts: () => {
        forgetWidths()
        forgetLines()
      },
    }
  },
}
