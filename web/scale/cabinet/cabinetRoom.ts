import { Mesh, Vector3, type BufferGeometry, type Object3D } from 'three'
import colors from '../../src/design/games.colors.json' with { type: 'json' }
import { withoutItems } from '../../src/world/books/emptyShelves.ts'
import type { Engine } from '../../src/world/Engine.ts'
import type { FurnitureBuilders, Piece, RoomDescription } from '../../src/world/rooms/RoomDescription.ts'
import { cabinetPieces, cabinetShades, CABINET_FRONT_Z, wallPieces, type CabinetPlace } from '../../src/world/rooms/games/furniture.ts'
import { LIGHT, NIGHT_LIGHT, PAINTS } from '../../src/world/rooms/games/paints.ts'
import { brushedPaint, rollerPaint } from '../../src/world/rooms/games/surfaces.ts'

/** The view of the games room is 800 mm high and ends below the lid of the cabinet, so the room is so high. The lamp hangs at the right side of it. */
const FRAME = { width: 1415, height: 1385, lamp: 1210 }

export interface Camera {
  from: readonly [number, number, number]
  at: readonly [number, number, number]
  /** The angle of the lens in degrees, from the lower to the upper edge of the picture. */
  lens: number
}

/**
 * The red cabinet of the games room with its wall, its floor, and its light, and nothing else, only for the tests. The room of the games uses the same
 * modules. The other parts of a room come from the first room, and nobody sees them.
 */
export function createCabinetRoom(first: RoomDescription) {
  const own = new Set<BufferGeometry>()
  const keep = (pieces: Piece[]) => {
    for (const { geometry } of pieces) own.add(geometry)
    return pieces
  }
  let place: CabinetPlace = { left: 0, floor: 0, front: 0 }
  const furniture: FurnitureBuilders = {
    ...first.furniture,
    walls: (room, materials) => keep(wallPieces(room, materials)),
    cabinet: (room, materials) => {
      place = { left: 0, floor: room.floor, front: CABINET_FRONT_Z }
      return keep(cabinetPieces(place, materials))
    },
    shades: (_, materials) => keep(cabinetShades(place, materials)),
  }
  const description: RoomDescription = {
    ...first,
    id: 'test cabinet',
    library: (view) => withoutItems(first.library(view)),
    layout: (shape, tokens) => {
      const room = first.layout(shape, tokens)
      return { ...room, width: FRAME.width, height: FRAME.height, lamp: { x: FRAME.lamp, top: FRAME.height + 150 } }
    },
    look: {
      ...first.look,
      wall: { surface: rollerPaint, color: colors.wall },
      lowerWall: { surface: brushedPaint, color: colors.skirting },
      floor: colors.ash,
      paints: { ...first.look.paints, ...PAINTS },
      light: LIGHT,
      nightLight: NIGHT_LIGHT,
    },
    furniture,
  }
  return {
    description,
    get place() {
      return place
    },
    /** Hides everything that isn't the cabinet, the wall, or the floor. The lights stay. */
    showAlone: ({ root }: Engine) => {
      root.traverse((thing: Object3D) => { if (thing instanceof Mesh && !own.has(thing.geometry as BufferGeometry)) thing.visible = false })
    },
    /** The pixel of a place, from the lower left corner of the picture. */
    pixelOf: ({ rig: { camera } }: Engine, [x, y, z]: readonly [number, number, number], width: number, height: number): [number, number] => {
      const at = new Vector3(place.left + x, place.floor + y, place.front + z).project(camera)
      return [Math.floor(((at.x + 1) / 2) * width), Math.floor(((at.y + 1) / 2) * height)]
    },
    /** Draws the cabinet from a place, in millimeters from its lower left front corner. */
    look: (engine: Engine, { from, at, lens }: Camera) => {
      const { camera } = engine.rig
      const [x, y, z] = [place.left, place.floor, place.front]
      camera.fov = lens
      camera.near = 20
      camera.far = 12_000
      camera.position.set(from[0] + x, from[1] + y, from[2] + z)
      camera.lookAt(at[0] + x, at[1] + y, at[2] + z)
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      return engine.takePicture()
    },
  }
}
