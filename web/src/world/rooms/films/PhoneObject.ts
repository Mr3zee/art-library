import { Box3, CatmullRomCurve3, Group, Mesh, TubeGeometry, Vector3, type MeshStandardMaterial } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import colors from '../../../design/films.colors.json' with { type: 'json' }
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
import { Coil, drilledDisc, softPlate } from './forms.ts'
import { paintOf, TAPE } from './paints.ts'

const WIDTH = 82
const LABEL = { width: 98, height: 16.6 }
/** The front of the case, from the wall. The phone is flat, because the back post of the trolley is 62 mm in front of the wall. */
const FRONT = 30
/** The receiver rises this far from its forks when the phone rings. */
const HOP_MM = 5
/** The dial on the case. The holes go counter-clockwise from the 1, and the stop for the finger is between the 1 and the 0. */
const DIAL = { y: -12, radius: 28.4, hole: 4.5, reach: 20.4, first: 60, step: 27, stop: -29 }
const DIGIT = { width: 6, height: 7 }
/** The numbers lie on this plane, and the wheel turns in front of it. */
const FACE_Z = FRONT + 2.4
const WHEEL_Z = FACE_Z + 0.9
const placeOfHole = (hole: number) => {
  const angle = ((DIAL.first + hole * DIAL.step) * Math.PI) / 180
  return [Math.cos(angle) * DIAL.reach, Math.sin(angle) * DIAL.reach] as const
}
/** The cord hangs from the plug of the receiver to the one at the left side of the case. */
const CORD = [[-45, 33, 42], [-47, 14, 42], [-52, -12, 37], [-54.5, -34, 30], [-53, -46, 23.4], [-47, -48.6, 19.4], [-41, -46, 18]] as const
const CORD_END = CORD[CORD.length - 1] ?? [0, 0, 0]
const CORD_LENGTH = CORD[0][1] - CORD_END[1]

/** An orange phone of bakelite on the wall. It calls the front desk with the reader's card, as the bell in the room of the books. */
class PhoneObject implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  neighbor: DeskBell['neighbor'] = null
  onMove: () => void = () => undefined
  private readonly receiver = new Group()
  private readonly dial = new Group()
  private readonly cord: Mesh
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
    const bakelite = new SolidBuilder()
    const chrome = new SolidBuilder()
    const ivory = new SolidBuilder()
    const black = new SolidBuilder()
    // The plate on the wall with four screws, and the case.
    chrome.plate({ x: -WIDTH / 2 - 11, y: -52, z: 0, width: WIDTH + 22, height: 98, depth: 7, bevel: 1.2, round: 9, corners: 12, crown: 0.05 })
    for (const x of [-WIDTH / 2 - 5.4, WIDTH / 2 + 5.4]) for (const y of [-45, 39]) addScrew(chrome, x, y, 7, 2.6, x + y)
    bakelite.add(softPlate({ width: WIDTH, height: 116, depth: FRONT - 6, round: 15, bevel: 8, corners: 16, steps: 8, taper: 0.03 }), at(-WIDTH / 2, -58, 6))
    // The forks of the receiver.
    for (const x of [-26, 26]) chrome.add(turned([[7.6, 0], [7.4, 1], [6.2, 2], [5.6, 6], [6, 9.4], [8, 12], [7.6, 13], [0, 13.4]], 48, 2), facing(x, 48, FRONT - 1))
    // The ring with the numbers lies in the case, and a chrome ring is around it.
    ivory.add(turned([[32, 0], [32, 1.7], [31.2, 2.4], [0, 2.4]], 96, 1), facing(0, DIAL.y, FRONT))
    chrome.add(turned([[34.4, -0.4], [34.2, 1.2], [33.4, 2], [32.4, 1.9], [31.9, 1]], 96, 2), facing(0, DIAL.y, FRONT))
    // The stop for the finger is a bent strip. It starts outside of the wheel and goes over it.
    const stop = at(0, DIAL.y, 0).multiply(at(0, 0, 0).makeRotationZ((DIAL.stop * Math.PI) / 180))
    chrome.add(softPlate({ width: 15.4, height: 3.6, depth: 1, round: 1.6, bevel: 0.4, corners: 6, steps: 2 }), stop.clone().multiply(at(17.4, -1.8, WHEEL_Z + 2.4)))
    chrome.add(softPlate({ width: 2, height: 3.6, depth: WHEEL_Z + 3 - FRONT, round: 0.6, bevel: 0.3, corners: 4, steps: 2 }), stop.clone().multiply(at(30.6, -1.8, FRONT)))

    // The wheel with the finger holes turns in front of the numbers.
    const wheel = new SolidBuilder()
    wheel.add(drilledDisc({ radius: DIAL.radius, depth: 1.6, holes: Array.from({ length: 10 }, (_, hole) => [...placeOfHole(hole), DIAL.hole] as const) }), at(0, 0, 0))
    wheel.add(turned([[13, 1.6], [12.8, 2.4], [12, 2.8], [11.2, 2.4]], 72, 2), facing(0, 0, 0))
    const middle = new SolidBuilder()
    middle.add(turned([[11.6, 1.6], [11.4, 2.3], [9, 2.9], [5, 3.25], [0, 3.35]], 64, 3), facing(0, 0, 0))
    this.dial.add(new Mesh(wheel.build(), paintOf(materials, 'chrome')), new Mesh(middle.build(), paintOf(materials, 'orange')))
    this.dial.position.set(0, DIAL.y, WHEEL_Z)

    // The receiver lies across the top in the two forks. Each end has a cap with a groove.
    const receiver = new SolidBuilder()
    const [y, z] = [50, FRONT + 15]
    const handle = [[-47, -2, -3], [-34, 5, 0], [-16, 9, 1], [16, 9, 1], [34, 5, 0], [47, -2, -3]].map(([x = 0, dy = 0, dz = 0]) => new Vector3(x, y + dy, z + dz))
    receiver.add(new TubeGeometry(new CatmullRomCurve3(handle), 72, 8.4, 36), at(0, 0, 0))
    for (const side of [-1, 1]) {
      const cup = [[0, -14], [13.6, -14], [15.4, -13], [16, -11.4], [16, -9.2], [15.5, -8.9], [15.5, -8.3], [16.2, -8], [16.1, -5], [14.2, -0.6], [11, 3], [7, 7], [0, 8]] as const
      receiver.add(turned(cup, 72, 3), at(side * 45, y - 2, z - 2).multiply(at(0, 0, 0).makeScale(1, 1, 0.72)))
    }

    // The coil of the cord with a plug at each end. Its lower end is the origin, so it stretches with the hop of the receiver.
    const line = new CatmullRomCurve3(CORD.map(([x, high, deep]) => new Vector3(x, high - CORD_END[1], deep)), false, 'centripetal')
    line.arcLengthDivisions = 400
    const cord = new SolidBuilder()
    cord.add(new TubeGeometry(new Coil(line, 34, 2.7), 34 * 22, 0.95, 7), at(0, 0, 0))
    black.add(turned([[3.6, 0], [3.4, 3], [2.4, 6], [1.2, 7]].reverse().map(([radius = 0, high = 0]) => [radius, -high] as const), 32, 2), at(CORD[0][0], CORD[0][1] + 1.6, CORD[0][2]))
    black.add(turned([[4.4, -1], [4.2, 1.4], [3, 2.6], [1.2, 6]], 32, 2), at(CORD_END[0] + 1.2, CORD_END[1], CORD_END[2]).multiply(at(0, 0, 0).makeRotationZ(Math.PI / 2)))
    this.cord = new Mesh(cord.build(), paintOf(materials, 'orange'))
    this.cord.position.y = CORD_END[1]
    chrome.plate({ x: -51, y: -79, z: 0, width: 102, height: 20, depth: 3, bevel: 0.8, round: 3, corners: 8, crown: 0.05 })

    const [plate, body, ear] = [new Mesh(chrome.build(), paintOf(materials, 'chrome')), new Mesh(bakelite.build(), paintOf(materials, 'orange')), new Mesh(receiver.build(), paintOf(materials, 'orange'))]
    this.receiver.add(ear)
    this.group.add(plate, body, new Mesh(ivory.build(), paintOf(materials, 'ivory')), new Mesh(black.build(), paintOf(materials, 'black')), this.dial, this.receiver, this.cord)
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
    const digit = { ...DIGIT, size: 6, font: 'font.label', tape: { ground: colors.ivory, ink: colors.black }, lines: 1 } as const
    const digits = Array.from({ length: 10 }, (_, hole) => ({ ...digit, text: String((hole + 1) % 10) }))
    this.sheet = new TextSheet([{ ...LABEL, text: t('desk.bell.tent'), size: 13.8, font: 'font.label', tape: TAPE, lines: 1 }, ...digits, ...(this.neighbor ? [this.neighbor.text()] : [])], density)
    this.material.map = this.sheet.texture
    this.material.needsUpdate = true
    // The sign and the numbers of the dial are one picture, so they are one drawing.
    const { sheet } = this
    const papers = digits.map((_, hole) => {
      const [x, y] = placeOfHole(hole)
      return createPaper(DIGIT.width, DIGIT.height, sheet.rectOf(hole + 1)).translate(x, DIAL.y + y + DIGIT.height / 2, FACE_Z + 0.05)
    })
    this.label = new Mesh(mergeGeometries([createPaper(LABEL.width, LABEL.height, sheet.rectOf(0)).translate(0, -60.6, 3.3), ...papers]), this.material)
    this.label.receiveShadow = true
    this.group.add(this.label)
    this.neighbor?.onPrint(this.sheet.rectOf(digits.length + 1))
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
    const high = Math.max(0, Math.min(HOP_MM, this.hop.value))
    this.receiver.position.y = high
    // Both ends of the cord stay in their plugs, and the coils open.
    this.cord.scale.y = 1 + high / CORD_LENGTH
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
