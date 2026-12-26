import { Group, Mesh, PlaneGeometry, type BufferGeometry, type Material } from 'three'
import type { SharedMaterials } from '../materials/materials.ts'
import { flatShade } from '../objects/DeskObject.ts'
import { SOLID } from '../solids.ts'
import { BOARD, buildFelt, buildFittings, buildFrame, buildStrut, HANG, TAG } from './boardForm.ts'

/** The board leans back, and its strut holds it. In radians. */
export const LEAN = 0.2
/** The soft shadows of the key on the felt: the middle from the middle of the key, and the size. */
const OF_KEY = [[2.4, -4, 15, 72], [7.4, -20.6, 20, 22], [2.4, 19.4, 34, 34]] as const

/** The lamp is above and to the left, so the shadow of the tag is a little lower and to the right. */
const OF_TAG = { x: TAG.x + 1.2, y: TAG.top - TAG.height / 2 - 1.8, width: TAG.width + 5, height: TAG.height + 5, soft: 6 } as const

/** A plane for the soft shadow of a sheet. The picture of the shadow is round, so only the border of the plane has its soft edge. */
function sheetShade({ x, y, width, height, soft }: typeof OF_TAG): BufferGeometry {
  const geometry = new PlaneGeometry(width, height, 3, 3)
  const [position, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')]
  for (let index = 0; index < position.count; index++) {
    const [column, row] = [index % 4, Math.floor(index / 4)]
    position.setXY(index, x + ([-width / 2, soft - width / 2, width / 2 - soft, width / 2][column] ?? 0), y + ([height / 2, height / 2 - soft, soft - height / 2, -height / 2][row] ?? 0))
    uv.setXY(index, [0, 0.5, 0.5, 1][column] ?? 0, [1, 0.5, 0.5, 0][row] ?? 0)
  }
  return geometry
}

/** The forms of a key board. Both boards share them. */
export interface BoardForms {
  solid: readonly (readonly [BufferGeometry, Material])[]
  soft: readonly (readonly [BufferGeometry, Material])[]
  strut: readonly [BufferGeometry, Material]
}

export const createBoardForms = ({ deskWood, keyFelt, deskBrass }: SharedMaterials): BoardForms => ({
  solid: [[buildFrame(), deskWood], [buildFelt(), keyFelt]],
  soft: [[buildFittings(), deskBrass]],
  strut: [buildStrut(), deskWood],
})

/** A small board that stands on the desk, with the hook for the key and the pin for its tag. The middle of its lower edge is the origin. */
export class KeyBoard {
  readonly group = new Group()
  private readonly body = new Group()
  private readonly strut = new Group()
  private readonly ofKey = new Group()
  private readonly ofTag: Mesh
  private readonly onDesk: readonly Mesh[]

  constructor(forms: BoardForms, { footShade }: Pick<SharedMaterials, 'footShade'>) {
    const strut = new Mesh(...forms.strut)
    this.strut.position.set(0, BOARD.hinge, -BOARD.back)
    this.strut.add(strut)
    const solid = forms.solid.map(([geometry, material]) => new Mesh(geometry, material))
    for (const mesh of [strut, ...solid]) mesh.userData[SOLID] = true
    this.ofKey.position.set(HANG.x, HANG.y, 0.04)
    const shade = (x: number, y: number, width: number, height: number) => {
      const mesh = new Mesh(new PlaneGeometry(width, height), footShade)
      mesh.position.set(x, y, 0)
      return mesh
    }
    for (const [x, y, width, height] of OF_KEY) this.ofKey.add(shade(x, y, width, height))
    this.ofTag = new Mesh(sheetShade(OF_TAG), footShade)
    this.ofTag.position.z = 0.02
    this.body.add(...solid, this.ofTag, this.ofKey, ...forms.soft.map(([geometry, material]) => new Mesh(geometry, material)), this.strut)
    // The wide shadow falls behind the board, and the dark one is where it touches the desk top.
    this.onDesk = [flatShade(footShade, 7, 0.2, -16, BOARD.width + 34, 58), flatShade(footShade, 1.5, 0.25, 0.5, BOARD.width + 7, 9), flatShade(footShade, 1.5, 0.3, 0.5, BOARD.width + 7, 9)]
    this.group.add(this.body, ...this.onDesk)
    this.stand(0, 1)
  }

  /**
   * @param height of the lower edge above the desk top
   * @param open from 0 for a flat board in the slot to 1 for a standing one
   */
  stand(height: number, open: number) {
    this.body.position.y = height
    this.body.rotation.x = -LEAN * open
    this.strut.rotation.x = 2 * LEAN * open
    const near = open * Math.max(0, 1 - height / 26)
    for (const shade of this.onDesk) {
      shade.visible = near > 0.02
      shade.scale.setScalar(Math.max(0.01, near))
    }
  }

  /** @param near 1 for a key that hangs on the hook with its tag beside it, and 0 for one that is away */
  shadeKey(near: number) {
    this.ofTag.visible = near > 0.02
    // The shadow gets smaller around the middle of the tag.
    const small = 0.6 + 0.4 * near
    this.ofTag.scale.set(small, small, 1)
    this.ofTag.position.set(OF_TAG.x * (1 - small), OF_TAG.y * (1 - small), 0.02)
    this.ofKey.visible = near > 0.02
    this.ofKey.scale.set(Math.max(0.01, near), 0.7 + 0.3 * near, 1)
  }
}
