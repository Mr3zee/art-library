import { CoverShelf } from './CoverShelf.ts'
import { ItemField } from './ItemField.ts'
import type { ItemKind, ItemParts, ItemsOnBoards, OpenItem } from './itemKind.ts'
import { SpineAtlas } from './SpineAtlas.ts'

/** Puts the items of one kind into a room. @param open makes the item in front of the reader */
export function createItems(kind: ItemKind, parts: ItemParts, open: (items: Omit<ItemsOnBoards, 'pulled'>) => OpenItem): ItemsOnBoards {
  const { renderer, materials, motor, room } = parts
  const atlas = new SpineAtlas(renderer, kind.edge)
  const covers = new CoverShelf(renderer, kind.front)
  const field = new ItemField(kind, materials, atlas, covers, motor, room.row, { bookcase: room.bays, cart: [{ left: room.cart.boardLeft, right: room.cart.boardLeft + room.cart.boardWidth }] })
  const items = { atlas, covers, field }
  return { ...items, pulled: open(items) }
}
