import { ExtrudeGeometry, Group, Mesh, Shape, Vector2, type BufferGeometry, type MeshStandardMaterial } from 'three'
import type { SharedMaterials } from '../materials/materials.ts'
import { at } from '../objects/parts.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { turned } from '../objects/turned.ts'
import { withoutBack } from '../objects/withoutBack.ts'
import { SOLID } from '../solidMarks.ts'
import { printPart } from './figurePicture.ts'
import { SIGN } from './figurePlan.ts'
import { PaintedBuilder } from './PaintedBuilder.ts'

const ARROW = { x: 65, half: 7.2 } as const
const FOOT = [[17, 0], [17, 1.4], [15.6, 2.6], [8, 3.8], [3.4, 5], [2.3, 7.4], [1.6, 9]] as const

/** An arrow of thick enamel that looks to the right. */
function buildArrow(): BufferGeometry {
  const { half } = ARROW
  const line = [[-half, 0.9], [half - 5.4, 0.9], [half - 6.2, 5], [half - 4.4, 5], [half, 0]] as const
  const points = [...line, ...line.slice(0, -1).map(([x, y]) => [x, -y] as const).toReversed()]
  return new ExtrudeGeometry(new Shape(points.map(([x, y]) => new Vector2(x, y))), { depth: 0.3, bevelEnabled: true, bevelSize: 0.2, bevelOffset: -0.2, bevelThickness: 0.2, bevelSegments: 1 })
}

/**
 * The small sign "Rooms" on the front desk: green enamel in a brass frame on a stand, with the look of the way signs on the wall. Its arrow leads to the
 * figures of the rooms.
 *
 * @param paint the material of the painted and printed parts of the figures, see `RoomFigures.paint`
 */
export class RoomsSign {
  readonly group = new Group()
  /** Where the sign stands, and how high its plate is above the desk top. */
  place: { readonly x: number; readonly high: number } = SIGN.beside
  private readonly stand: Mesh
  private readonly face: Mesh

  constructor({ deskBrass }: Pick<SharedMaterials, 'deskBrass'>, paint: MeshStandardMaterial) {
    const painted = new PaintedBuilder()
    painted.with('enamel').plate({ x: -SIGN.width / 2, y: 0, z: 0, width: SIGN.width, height: SIGN.height, depth: 2, bevel: 0.7, round: 2, crown: 0 })
    painted.with('arrow').add(buildArrow(), at(ARROW.x - SIGN.width / 2, SIGN.height / 2, 2))
    const { left, width, height } = SIGN.word
    // The print has the enamel of the plate behind the word.
    painted.front({ x: left + (width - SIGN.width) / 2, y: (SIGN.height - height) / 2, z: 2.1, width, height, proud: 0, round: 'x' }, printPart('sign'))
    this.face = new Mesh(withoutBack(painted.build()), paint)
    this.stand = new Mesh(undefined, deskBrass)
    this.face.position.z = 3
    for (const mesh of [this.face, this.stand]) mesh.userData[SOLID] = true
    this.group.position.z = SIGN.z
    this.group.add(this.stand, this.face)
    this.setPlace(false)
  }

  /** @param isAbove a narrow window has no place beside the card, so the sign stands higher and shows above it */
  setPlace(isAbove: boolean) {
    this.place = isAbove ? SIGN.above : SIGN.beside
    const { x, high } = this.place
    this.group.position.x = x
    this.face.position.y = high
    const brass = new SolidBuilder()
    brass.add(turned(FOOT), at(0, 0, 0))
    brass.add(turned([[1.6, 8], [1.6, high + 2]]), at(0, 0, 0))
    const { width, height, rim } = SIGN
    brass.plate({ x: -width / 2 - rim, y: high - rim, z: 1, width: width + 2 * rim, height: height + 2 * rim, depth: 2.6, bevel: 1.2, round: 2 + rim })
    this.stand.geometry.dispose()
    this.stand.geometry = withoutBack(brass.build())
  }

  dispose() {
    for (const mesh of [this.face, this.stand]) mesh.geometry.dispose()
  }
}
