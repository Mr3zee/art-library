import { Box3, CatmullRomCurve3, Group, Mesh, TubeGeometry, Vector3, type MeshStandardMaterial } from 'three'
import { tokens } from '../../../design/design.ts'
import { t } from '../../../texts/texts.ts'
import { deskBell, type DeskBell } from '../../objects/DeskBell.ts'
import { addScrew, at, facing, WALL_Z } from '../../objects/parts.ts'
import { createPaper } from '../../objects/paperSheet.ts'
import { defineObject, type Body, type BodyParts, type Hotspot } from '../../objects/RoomObject.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { TextSheet } from '../../objects/TextSheet.ts'
import { turned } from '../../objects/turned.ts'
import { behind } from '../../room.ts'
import { SOLID } from '../../solids.ts'
import { Spring, type Motor } from '../../springs.ts'
import { paintOf, TAPE } from './paints.ts'

const WIDTH = 82
const LABEL = { width: 98, height: 16.6 }
/** The front of the case, from the wall. The phone is flat, because the back post of the trolley is 62 mm in front of the wall. */
const FRONT = 30
/** The receiver rises this far from its forks when the phone rings. */
const HOP_MM = 5

/** An orange phone on the wall. It calls the front desk with the reader's card, as the bell in the room of the books. */
class PhoneObject implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  neighbor: DeskBell['neighbor'] = null
  onMove: () => void = () => undefined
  private readonly receiver = new Group()
  private readonly dial = new Group()
  private readonly hop = new Spring(0, 0.01, tokens['motion.follow'])
  private readonly turn = new Spring(0, 0.002, tokens['motion.settle'])
  private readonly motor: Motor
  private readonly material: MeshStandardMaterial
  private sheet: TextSheet | null = null
  private label: Mesh | null = null

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    this.material = materials.bellCard
    this.group.position.copy(behind(room, room.bell.x, room.bell.y, WALL_Z))
    const orange = new SolidBuilder()
    const chrome = new SolidBuilder()
    const ivory = new SolidBuilder()
    // The plate on the wall with four screws, and the case.
    chrome.plate({ x: -WIDTH / 2 - 11, y: -52, z: 0, width: WIDTH + 22, height: 98, depth: 7, bevel: 1.2, round: 9 })
    for (const x of [-WIDTH / 2 - 5.4, WIDTH / 2 + 5.4]) for (const y of [-45, 39]) addScrew(chrome, x, y, 7, 2.6, x + y)
    orange.plate({ x: -WIDTH / 2, y: -58, z: 6, width: WIDTH, height: 116, depth: FRONT - 6, bevel: 7, round: 15, corners: 8, crown: 0.24 })
    // The forks of the receiver.
    for (const x of [-26, 26]) chrome.add(turned([[7, 0], [6.4, 4], [6, 9], [8, 13], [0, 13.4]], 28, 2), facing(x, 48, FRONT - 1))
    ivory.add(turned([[33, 0], [32.4, 1], [30, 2.2], [0, 2.4]], 64, 1), facing(0, -12, FRONT))
    for (let hole = 0; hole < 10; hole++) {
      const angle = -0.55 + hole * 0.52
      ivory.add(turned([[4.6, 0], [4.4, 0.6], [0, 0.6]], 18, 1), facing(Math.cos(angle) * 21, -12 + Math.sin(angle) * 21, FRONT + 3.9), 0.1)
    }
    // The plate with the finger holes turns. The holes are dark discs that turn with it.
    const disc = new SolidBuilder()
    disc.add(turned([[28, 0], [27.6, 1.2], [26.6, 1.6], [12, 1.6]], 64, 1), facing(0, 0, 2.4))
    const holes = new SolidBuilder()
    for (let hole = 0; hole < 10; hole++) {
      const angle = -0.55 + hole * 0.52
      holes.add(turned([[4.5, 0], [4.3, 0.35], [0, 0.35]], 20, 1), facing(Math.cos(angle) * 20, Math.sin(angle) * 20, 4))
    }
    holes.add(turned([[11, 0], [10.4, 1.4], [0, 2.2]], 36, 1), facing(0, 0, 3.6))
    this.dial.add(new Mesh(disc.build(), paintOf(materials, 'chrome')), new Mesh(holes.build(), paintOf(materials, 'black')))
    this.dial.position.set(0, -12, FRONT + 0.4)
    chrome.block({ x: 20, y: -34, z: FRONT + 1, width: 8, height: 2.2, depth: 5, bevel: 0.7, grain: 'x', seed: 4 })

    // The receiver lies across the top in the two forks.
    const receiver = new SolidBuilder()
    const [y, z] = [50, FRONT + 15]
    const handle = [[-47, -2, -3], [-34, 5, 0], [-16, 9, 1], [16, 9, 1], [34, 5, 0], [47, -2, -3]].map(([x = 0, dy = 0, dz = 0]) => new Vector3(x, y + dy, z + dz))
    receiver.add(new TubeGeometry(new CatmullRomCurve3(handle), 40, 8.4, 18), at(0, 0, 0))
    for (const side of [-1, 1]) receiver.add(turned([[0, -14], [14.4, -14], [16.4, -12], [16, -5], [11, 3], [7, 7], [0, 8]], 36), at(side * 45, y - 2, z - 2).multiply(at(0, 0, 0).makeScale(1, 1, 0.72)))

    // The cord is a coil. It hangs from the receiver to the case.
    const coil = Array.from({ length: 421 }, (_, index) => {
      const share = index / 420
      const angle = index * 0.62
      return new Vector3(-45 - Math.sin(share * Math.PI) * 9 + share * 20 + Math.cos(angle) * 2.9, y - 14 - Math.sin(share * Math.PI) * 40 - share * 88, z - 3 - share * 32 + Math.sin(angle) * 2.9)
    })
    const cord = new SolidBuilder()
    cord.add(new TubeGeometry(new CatmullRomCurve3(coil), 1100, 0.95, 5), at(0, 0, 0), 0.7)
    chrome.plate({ x: -51, y: -79, z: 0, width: 102, height: 20, depth: 3, bevel: 0.8, round: 3, corners: 3 })

    const [plate, body, ear] = [new Mesh(chrome.build(), paintOf(materials, 'chrome')), new Mesh(orange.build(), materials.hand), new Mesh(receiver.build(), materials.hand)]
    this.receiver.add(ear)
    this.group.add(plate, body, new Mesh(ivory.build(), paintOf(materials, 'ivory')), this.dial, this.receiver, new Mesh(cord.build(), materials.hand))
    this.group.traverse((object) => {
      object.receiveShadow = true
      object.userData[SOLID] = true
    })
    // The small parts lie on these ones, so nobody sees their shadows.
    for (const object of [plate, body, ear]) object.castShadow = true
    const { position } = this.group
    this.hotspot = { order: 1, box: new Box3(position.clone().add(new Vector3(-62, -80, 0)), position.clone().add(new Vector3(62, 68, FRONT + 36))) }
  }

  print(density: number) {
    this.sheet?.texture.dispose()
    if (this.label) {
      this.group.remove(this.label)
      this.label.geometry.dispose()
    }
    this.sheet = new TextSheet([{ ...LABEL, text: t('desk.bell.tent'), size: 13.8, font: 'font.label', tape: TAPE, lines: 1 }, ...(this.neighbor ? [this.neighbor.text()] : [])], density)
    this.material.map = this.sheet.texture
    this.material.needsUpdate = true
    this.label = new Mesh(createPaper(LABEL.width, LABEL.height, this.sheet.rectOf(0)).translate(0, -60.6, 3.3), this.material)
    this.label.receiveShadow = true
    this.group.add(this.label)
    this.neighbor?.onPrint(this.sheet.rectOf(1))
  }

  /** The receiver hops on its forks, and the dial turns a little. */
  ring() {
    this.hop.push(110)
    this.turn.push(3)
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const isHopping = this.hop.step(seconds)
    const isTurning = this.turn.step(seconds)
    this.receiver.position.y = Math.max(0, Math.min(HOP_MM, this.hop.value))
    this.dial.rotation.z = -this.turn.value
    this.onMove()
    return isHopping || isTurning
  }

  dispose() {
    this.motor.stop(this.step)
    this.sheet?.texture.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

export const phone = defineObject({ ...deskBell, isMover: true, create: (parts) => new PhoneObject(parts) })
