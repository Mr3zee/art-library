import { Group, Mesh, type MeshStandardMaterial } from 'three'
import { t } from '../../../texts/texts.ts'
import { addFrame, addScrew, at, WALL_Z } from '../../objects/parts.ts'
import { createPaper } from '../../objects/paperSheet.ts'
import { defineObject, type Body, type BodyParts } from '../../objects/RoomObject.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { TextSheet } from '../../objects/TextSheet.ts'
import { turned } from '../../objects/turned.ts'
import { behind } from '../../room.ts'
import { SOLID } from '../../solids.ts'
import { PAINTS, paintOf, TAPE } from './paints.ts'

const SIGN = { width: 122, height: 32 }
/** A narrow window sees the wall from the left bay, so the sign is not at the edge. */
const FROM_LEFT_MM = 44
const TEXT = { width: 84, height: 22, left: 28 }

/** A sign of green enamel in the upper corner of the wall. It shows the way to the books. It has no use before the reader can go from room to room. */
class WaySign implements Body {
  readonly group = new Group()
  onMove: () => void = () => undefined
  private readonly material: MeshStandardMaterial
  private sheet: TextSheet | null = null
  private label: Mesh | null = null

  constructor({ materials, room }: BodyParts) {
    this.material = materials.waySign
    const { width, height } = SIGN
    this.group.position.copy(behind(room, room.bookcase.left + width / 2 + FROM_LEFT_MM, (room.bookcase.top + room.height) / 2 + 12, WALL_Z))
    const enamel = new SolidBuilder()
    enamel.plate({ x: -width / 2, y: -height / 2, z: 1, width, height, depth: 3, bevel: 1.2, round: 3, corners: 4 })
    const brass = new SolidBuilder()
    addFrame(brass, -width / 2 - 1.6, -height / 2 - 1.6, 0, width + 3.2, height + 3.2, 3)
    brass.block({ x: -width / 2 - 1, y: -height / 2 - 1, z: 0, width: width + 2, height: height + 2, depth: 1.4, bevel: 0.4, grain: 'x', seed: 3 })
    for (const side of [-1, 1]) addScrew(brass, side * (width / 2 - 6), 0, 4, 2, side)
    const arrow = new SolidBuilder()
    arrow.add(turned([[0, -4], [6, -4], [6.2, -3.4], [0.4, 7], [0, 7]], 3, 1), at(-width / 2 + 21, 0, 3.4).multiply(at(0, 0, 0).makeRotationZ(Math.PI / 2)).multiply(at(0, 0, 0).makeScale(1.6, 1.6, 0.25)))
    const board = new Mesh(enamel.build(), paintOf(materials, 'green'))
    this.group.add(board, new Mesh(brass.build(), materials.brass), new Mesh(arrow.build(), paintOf(materials, 'ivory')))
    this.group.traverse((object) => {
      object.receiveShadow = true
      object.userData[SOLID] = true
    })
    // The small parts lie on this one, so nobody sees their shadows.
    board.castShadow = true
  }

  print(density: number) {
    this.dispose(false)
    this.sheet = new TextSheet([{ width: TEXT.width, height: TEXT.height, text: t('films.sign.books'), size: 17, font: 'font.label', tape: { ground: PAINTS.green.color, ink: TAPE.ink }, lines: 1 }], density)
    this.material.map = this.sheet.texture
    this.material.needsUpdate = true
    this.label = new Mesh(createPaper(TEXT.width, TEXT.height, this.sheet.rectOf(0)).translate(-SIGN.width / 2 + TEXT.left + TEXT.width / 2, TEXT.height / 2, 4.05), this.material)
    this.label.receiveShadow = true
    this.group.add(this.label)
  }

  dispose(isAll = true) {
    this.sheet?.texture.dispose()
    if (this.label) {
      this.group.remove(this.label)
      this.label.geometry.dispose()
    }
    if (!isAll) return
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

export const waySign = defineObject({ create: (parts) => new WaySign(parts) })
