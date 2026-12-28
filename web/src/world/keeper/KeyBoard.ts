import { Group, Mesh, PlaneGeometry, type BufferGeometry } from 'three'
import type { SharedMaterials } from '../materials/materials.ts'
import { withoutBack } from '../objects/withoutBack.ts'
import { SOLID } from '../solidMarks.ts'
import { BOARD, buildFelt, buildFittings, buildFoot, buildFrame, buildShoe, FOOT, HANG, LEAN, SHOE, TAG } from './boardForm.ts'

/** The soft shadows of the key on the felt: the middle from the middle of the key, and the size. */
const OF_KEY = [[2.4, -4, 15, 72], [7.4, -20.6, 20, 22], [2.4, 19.4, 34, 34]] as const

/** A soft shadow of a flat thing. */
interface Shade {
  x: number
  y: number
  width: number
  height: number
  /** The width of the soft edge. */
  soft: number
  /** How far the upper edge is moved to the side. */
  slant?: number
}
/** The lamp is above and to the left, so the shadow of the tag is a little lower and to the right. */
const OF_TAG: Shade = { x: TAG.x + 1.2, y: TAG.top - TAG.height / 2 - 1.8, width: TAG.width + 5, height: TAG.height + 5, soft: 6 }
/** On the desk, the shadow of the board goes away from the lamp: back and to the right. The dark one is where the foot stands. */
const ON_DESK: readonly Shade[] = [
  { x: 28, y: 36, width: BOARD.width + 16, height: 84, soft: 24, slant: 52 },
  { x: 2, y: 8, width: SHOE.width + 9, height: 38, soft: 6 },
]

/** A plane for the soft shadow of a sheet. The picture of the shadow is round, so only the border of the plane has its soft edge. */
function sheetShade({ x, y, width, height, soft, slant = 0 }: Shade): BufferGeometry {
  const geometry = new PlaneGeometry(width, height, 3, 3)
  const [position, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')]
  for (let index = 0; index < position.count; index++) {
    const [column, row] = [index % 4, Math.floor(index / 4)]
    const up = [height / 2, height / 2 - soft, soft - height / 2, -height / 2][row] ?? 0
    position.setXY(index, x + ([-width / 2, soft - width / 2, width / 2 - soft, width / 2][column] ?? 0) + (up / height) * slant, y + up)
    uv.setXY(index, [0, 0.5, 0.5, 1][column] ?? 0, [1, 0.5, 0.5, 0][row] ?? 0)
  }
  return geometry
}

/**
 * A small board that stands in its foot, with the hook for the key and the pin for the tag. Below the foot, a brass shoe runs on the rail of the desk. The
 * desk below the middle of the lower edge is the origin. What hangs on the board is in `body`, so it goes and leans with the board.
 */
export class KeyBoard {
  readonly group = new Group()
  /** The lower edge of the board is its origin, and its front is the plane Z = 0. */
  readonly body = new Group()

  constructor({ deskWood, keyFelt, deskBrass, footShade }: Pick<SharedMaterials, 'deskWood' | 'keyFelt' | 'deskBrass' | 'footShade'>) {
    const [shoe, foot, frame, felt] = [new Mesh(buildShoe(), deskBrass), new Mesh(buildFoot(), deskWood), new Mesh(buildFrame(), deskWood), new Mesh(buildFelt(), keyFelt)]
    for (const mesh of [shoe, foot, frame, felt]) mesh.userData[SOLID] = true
    foot.position.y = SHOE.top
    this.body.position.y = SHOE.top + FOOT.floor
    this.body.rotation.x = -LEAN
    const onFelt: Mesh[] = OF_KEY.map(([x, y, width, height]) => new Mesh(new PlaneGeometry(width, height).translate(HANG.x + x, HANG.y + y, 0.04), footShade))
    onFelt.push(new Mesh(sheetShade(OF_TAG).translate(0, 0, 0.02), footShade))
    this.body.add(frame, felt, ...onFelt, new Mesh(withoutBack(buildFittings()), deskBrass))
    // The shadow lies on the flat strip of the rail, so it is a little above the wood.
    const onDesk = ON_DESK.map((shade, index) => new Mesh(sheetShade(shade).rotateX(-Math.PI / 2).translate(0, 0.5 + index * 0.05, 0), footShade))
    this.group.add(shoe, foot, this.body, ...onDesk)
  }
}
