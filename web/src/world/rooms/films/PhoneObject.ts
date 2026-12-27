import { Box3, CatmullRomCurve3, Group, Mesh, TubeGeometry, Vector3, type MeshStandardMaterial } from 'three'
import { tokens } from '../../../design/design.ts'
import { t } from '../../../texts/texts.ts'
import { prefersReducedMotion } from '../../../design/reducedMotion.ts'
import { deskBell, type DeskBell } from '../../objects/DeskBell.ts'
import { addScrew, at, facing, WALL_Z } from '../../objects/parts.ts'
import { joinGeometries } from '../../objects/joinGeometries.ts'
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
import { HOOK, hookStrip, receiverBody, ROCK, rockAfter } from './phoneForm.ts'

const WIDTH = 82
const LABEL = { width: 98, height: 16.6 }
/** The front of the case, from the wall. The phone is flat, because the back post of the trolley is 62 mm in front of the wall. */
const FRONT = 30
/** Under the pointer, the receiver comes off its hooks a little. */
const PEEK_MM = 1.6
/** The dial on the case. The holes go counter-clockwise from the 1, and the stop for the finger is between the 1 and the 0. */
const DIAL = { y: -12, radius: 28.4, hole: 4.2, reach: 20.4, first: 60, step: 27, stop: -29 }
/** The face of the dial. The wheel turns in front of it. */
const FACE_Z = FRONT + 2.4
const WHEEL_Z = FACE_Z + 0.9
const placeOfHole = (hole: number) => {
  const angle = ((DIAL.first + hole * DIAL.step) * Math.PI) / 180
  return [Math.cos(angle) * DIAL.reach, Math.sin(angle) * DIAL.reach] as const
}
/** The digits behind the holes, from the 1. */
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] as const
const DIGIT = { side: 9.2, size: 6.4 } as const
/** The digits are so far in front of the face. Much nearer to it, the graphics card can't tell which of the two is in front. */
const DIGITS_MM = 0.5
/** The cord hangs from the plug of the receiver to the one at the left side of the case. */
const CORD = [[-45, 34, 43], [-45, 22, 43], [-47.5, 2, 41], [-53, -20, 35], [-56.5, -37, 28], [-55.6, -45.6, 22], [-50, -47.4, 18.6], [-40, -46, 18]] as const
/** The part of the cord in each plug and right after it, where it has no coils. */
const STRAIGHT = 0.085
const TURNS = 32
const CORD_END = CORD[CORD.length - 1] ?? [0, 0, 0]
const CORD_LENGTH = CORD[0][1] - CORD_END[1]

/** An orange phone of bakelite on the wall. It calls the front desk with the reader's card, as the bell in the room of the books. */
class PhoneObject implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  neighbor: DeskBell['neighbor'] = null
  onMove: () => void = () => undefined
  private readonly receiver = new Group()
  private readonly cord: Mesh
  private readonly hop = new Spring(0, 0.01, tokens['motion.follow'])
  /** The time since the bell in the phone began to ring, or `null` for a quiet phone. */
  private sinceRing: number | null = null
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
    // The plate on the wall with four screws, and the case.
    chrome.plate({ x: -WIDTH / 2 - 11, y: -52, z: 0, width: WIDTH + 22, height: 98, depth: 7, bevel: 1.2, round: 9, corners: 12, crown: 0.05 })
    for (const x of [-WIDTH / 2 - 5.4, WIDTH / 2 + 5.4]) for (const y of [-45, 39]) addScrew(chrome, x, y, 7, 2.6, x + y)
    bakelite.add(softPlate({ width: WIDTH, height: 116, depth: FRONT - 6, round: 15, bevel: 8, corners: 16, steps: 8, taper: 0.03 }), at(-WIDTH / 2, -58, 6))
    // Two hooks of bent sheet hold the receiver. Each one goes out of a plate on the case, and it leans as the handle does there.
    for (const side of [-1, 1]) {
      const place = at(side * HOOK.x, HOOK.y, HOOK.z).multiply(at(0, 0, 0).makeRotationZ(-side * HOOK.slope))
      chrome.add(hookStrip(HOOK.z - FRONT + 4), place.clone().multiply(at(0, 0, 0).makeRotationY(-Math.PI / 2)))
      chrome.add(softPlate({ width: 15, height: 9, depth: 1.8, round: 3, bevel: 0.7, corners: 8, steps: 3 }), place.clone().multiply(at(-7.5, HOOK.low - HOOK.y - 6.4, FRONT - HOOK.z - 0.4)))
    }
    // The dark face of the dial lies in the case, and a chrome ring is around it. The digits are on it, see `print`.
    ivory.add(turned([[32, 0], [32, 1.7], [31.2, 2.4], [0, 2.4]], 96, 1), facing(0, DIAL.y, FRONT), 0.022)
    chrome.add(turned([[34.4, -0.4], [34.2, 1.2], [33.4, 2], [32.4, 1.9], [31.9, 1]], 96, 2), facing(0, DIAL.y, FRONT))
    // The stop for the finger is a bent strip. It starts outside of the wheel and goes over it.
    const stop = at(0, DIAL.y, 0).multiply(at(0, 0, 0).makeRotationZ((DIAL.stop * Math.PI) / 180))
    chrome.add(softPlate({ width: 15.4, height: 3.6, depth: 1, round: 1.6, bevel: 0.4, corners: 6, steps: 2 }), stop.clone().multiply(at(17.4, -1.8, WHEEL_Z + 2.4)))
    chrome.add(softPlate({ width: 2, height: 3.6, depth: WHEEL_Z + 3 - FRONT, round: 0.6, bevel: 0.3, corners: 4, steps: 2 }), stop.clone().multiply(at(30.6, -1.8, FRONT)))

    // The wheel with the finger holes is in front of the face. A phone that rings doesn't turn its dial, so it is one drawing with the other chrome.
    chrome.add(drilledDisc({ radius: DIAL.radius, inner: 10, depth: 1.6, holes: { reach: DIAL.reach, radius: DIAL.hole, first: (DIAL.first * Math.PI) / 180, step: (DIAL.step * Math.PI) / 180, count: 10 }, parts: 28 }), at(0, DIAL.y, WHEEL_Z))
    chrome.add(turned([[13, 1.6], [12.8, 2.4], [12, 2.8], [11.2, 2.4]], 72, 2), facing(0, DIAL.y, WHEEL_Z))
    bakelite.add(turned([[11.6, 1.6], [11.4, 2.3], [9, 2.9], [5, 3.25], [0, 3.35]], 64, 3), facing(0, DIAL.y, WHEEL_Z))

    // The receiver lies across the top in the two hooks. Each end has a lid with a groove above it.
    const receiver = new SolidBuilder()
    receiver.add(receiverBody(), at(0, 0, 0))
    for (const side of [-1, 1]) receiver.add(turned([[0, 0], [13.2, 0], [15, 0.7], [15.8, 2], [15.8, 2.7], [15.3, 3.1], [15.3, 4], [0, 4]], 56, 2), at(side * 45, 34, 43).multiply(at(0, 0, 0).makeScale(1, 1, 0.72)))
    // The upper plug of the cord goes with the receiver.
    receiver.add(turned([[0, -7.4], [1.5, -7.4], [1.9, -7], [2.9, -3], [3.9, -0.6], [3.9, 0.6], [0, 0.6]], 32, 2), at(CORD[0][0], CORD[0][1], CORD[0][2]), 0.05)

    // The coil of the cord with a dark plug at each end. Its lower end is the origin, so it stretches and leans with the receiver.
    const line = new CatmullRomCurve3(CORD.map(([x, high, deep]) => new Vector3(x, high - CORD_END[1], deep)), false, 'centripetal')
    line.arcLengthDivisions = 400
    const cord = new SolidBuilder()
    const coil = new Coil(line, TURNS, 2.7, STRAIGHT)
    // Without so many divisions, the points of the tube are not at even distances, and the coils get corners.
    coil.arcLengthDivisions = TURNS * 60
    cord.add(new TubeGeometry(coil, TURNS * 22, 0.95, 8), at(0, 0, 0))
    ivory.add(turned([[0, -2], [4.6, -2], [4.6, 0.4], [4, 1.6], [2.9, 3.2], [1.9, 7], [1.5, 7.4], [0, 7.4]], 32, 2), at(CORD_END[0] - 1, CORD_END[1], CORD_END[2]).multiply(at(0, 0, 0).makeRotationZ(Math.PI / 2)), 0.05)
    this.cord = new Mesh(cord.build(), paintOf(materials, 'orange'))
    this.cord.position.y = CORD_END[1]
    chrome.plate({ x: -51, y: -79, z: 0, width: 102, height: 20, depth: 3, bevel: 0.8, round: 3, corners: 8, crown: 0.05 })

    const [plate, body, ear] = [new Mesh(chrome.build(), paintOf(materials, 'chrome')), new Mesh(bakelite.build(), paintOf(materials, 'orange')), new Mesh(receiver.build(), paintOf(materials, 'orange'))]
    this.receiver.add(ear)
    this.group.add(plate, body, new Mesh(ivory.build(), paintOf(materials, 'ivory')), this.receiver, this.cord)
    this.group.traverse((object) => {
      object.receiveShadow = true
      object.userData[SOLID] = true
    })
    // The small parts lie on these ones, so nobody sees their shadows.
    for (const object of [plate, body, ear]) object.castShadow = true
    const { position } = this.group
    this.hotspot = { order: 1, box: new Box3(position.clone().add(new Vector3(-62, -80, 0)), position.clone().add(new Vector3(62, 68, FRONT + 36))), onHover: this.answer }
  }

  print(density: number) {
    this.sheet?.texture.dispose()
    if (this.label) {
      this.group.remove(this.label)
      this.label.geometry.dispose()
    }
    const digits = DIGITS.map((text) => ({ width: DIGIT.side, height: DIGIT.side, text, size: DIGIT.size, font: 'font.label', tape: TAPE, lines: 1 }) as const)
    const others = this.neighbor ? [this.neighbor.text()] : []
    // The words are small, and the reader comes near to them.
    this.sheet = new TextSheet([{ ...LABEL, text: t('desk.bell.tent'), size: 13.8, font: 'font.label', tape: TAPE, lines: 1 }, ...others, ...digits], density * 2)
    this.material.map = this.sheet.texture
    this.material.needsUpdate = true
    const papers = [createPaper(LABEL.width, LABEL.height, this.sheet.rectOf(0)).translate(0, -60.6, 3.3)]
    for (const hole of DIGITS.keys()) {
      const [x, y] = placeOfHole(hole)
      papers.push(createPaper(DIGIT.side, DIGIT.side, this.sheet.rectOf(1 + others.length + hole)).translate(x, DIAL.y + y + DIGIT.side / 2, FACE_Z + DIGITS_MM))
    }
    this.label = new Mesh(joinGeometries(papers), this.material)
    // The box of the geometry has the dial in it. This is the place of the words alone.
    this.label.geometry.userData['words'] = new Box3().setFromObject(new Mesh(papers[0]))
    for (const paper of papers) paper.dispose()
    this.label.receiveShadow = true
    this.group.add(this.label)
    this.neighbor?.onPrint(this.sheet.rectOf(1))
  }

  private readonly answer = (isHovered: boolean) => {
    this.hop.aim(isHovered ? PEEK_MM : 0)
    this.motor.start(this.step)
  }

  /** The bell in the phone shakes the receiver in its hooks. */
  ring() {
    if (prefersReducedMotion()) return
    this.sinceRing = 0
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const isHopping = this.hop.step(seconds)
    if (this.sinceRing !== null) {
      this.sinceRing += seconds
      if (this.sinceRing >= ROCK.seconds) this.sinceRing = null
    }
    const { angle, lift } = rockAfter(this.sinceRing ?? 0)
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
    // The receiver turns around the middle between its two hooks.
    const high = Math.max(0, this.hop.value) + lift
    this.receiver.rotation.z = angle
    this.receiver.position.set(HOOK.low * sin, high + HOOK.low * (1 - cos), 0)
    // Both ends of the cord stay in their plugs, so the coils open and close, and the cord leans.
    const [fromX, fromY] = [CORD[0][0], CORD[0][1] - HOOK.low]
    const aside = fromX * cos - fromY * sin - fromX
    const up = high + fromX * sin + fromY * cos - fromY
    this.cord.scale.y = 1 + up / CORD_LENGTH
    this.cord.rotation.z = -Math.atan2(aside, CORD_LENGTH)
    this.onMove()
    return isHopping || this.sinceRing !== null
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
