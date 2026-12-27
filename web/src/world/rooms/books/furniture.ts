import { DRAW_ORDER } from '../../drawOrder.ts'
import { buildBoards, buildCart, buildCartBoards, buildCase, buildFootShades, buildRoom } from '../../objects/furniture.ts'
import type { FurnitureBuilders } from '../RoomDescription.ts'

const FLAT = { castsShadow: false, receivesShadow: false }

export const furniture: FurnitureBuilders = {
  walls: (room, { wall, wainscot, floor, wood }) => {
    const place = buildRoom(room)
    // Most of the wall is behind the furniture. After it, the graphics card computes only the visible part.
    const behind = { castsShadow: false, order: DRAW_ORDER.wall }
    return [
      { ...behind, geometry: place.wall, material: wall, name: 'wall' },
      { ...behind, geometry: place.wainscot, material: wainscot },
      { ...behind, geometry: place.floor, material: floor, name: 'floor', onlyFor: 'reader' },
      // A friend's room has no crate, so its floor has no trapdoor.
      { ...behind, geometry: place.plainFloor, material: floor, name: 'floor', onlyFor: 'guest' },
      { ...behind, geometry: place.rail, material: wood },
    ]
  },
  // Its base is behind the drawers.
  cabinet: (room, { wood }, tokens) => [{ geometry: buildCase(room, tokens).wood, material: wood, name: 'bookcase', order: DRAW_ORDER.bookcase }],
  boards: (room, rows, tokens) => buildBoards(room, rows, tokens).wood,
  cart: (room, plan, materials, tokens) => {
    const { wood, brass, rubber } = buildCart(room, plan, tokens)
    return [
      { geometry: wood, material: materials.wood, name: 'cart' },
      { geometry: brass, material: materials.brass, name: 'cart' },
      { geometry: rubber, material: materials.rubber, name: 'cart' },
    ]
  },
  cartBoards: (room, rows, tokens) => buildCartBoards(room, rows, tokens).wood,
  shades: (room, { shade, footShade }, tokens) => {
    const { flat, ofReader, ofGuest } = buildFootShades(room, tokens)
    return [
      { ...FLAT, geometry: flat, material: shade },
      { ...FLAT, geometry: ofReader, material: footShade, onlyFor: 'reader' },
      { ...FLAT, geometry: ofGuest, material: footShade, onlyFor: 'guest' },
    ]
  },
}
