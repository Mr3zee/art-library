import { PlaneGeometry } from 'three'
import { DRAW_ORDER } from '../../drawOrder.ts'
import { buildBoards, buildCase, buildRoom, buildShades, SHADE } from '../../objects/furniture.ts'
import { WALL_Z } from '../../objects/parts.ts'
import { behind, type Room } from '../../room.ts'
import type { FurnitureBuilders } from '../RoomDescription.ts'

/** The plate of the bell lies on the wallpaper. */
function bellShade(room: Room) {
  const { x, y } = behind(room, room.bell.x, room.bell.y, WALL_Z)
  return new PlaneGeometry(52, 82).translate(x - 2, y + 9, WALL_Z + 0.5)
}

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
  shades: (room, materials, tokens) => [...buildShades(room, materials, tokens), { ...SHADE, geometry: bellShade(room), material: materials.footShade, of: 'bell' }],
}
