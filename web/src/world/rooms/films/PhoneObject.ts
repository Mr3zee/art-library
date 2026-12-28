import { Box3, Group, Mesh, Vector3, type BufferGeometry, type MeshStandardMaterial, type Texture } from 'three'
import { tokens } from '../../../design/design.ts'
import { t } from '../../../texts/texts.ts'
import { prefersReducedMotion } from '../../../design/reducedMotion.ts'
import { deskBell, type DeskBell, type PictureRect } from '../../objects/DeskBell.ts'
import { at, facing } from '../../objects/parts.ts'
import { joinGeometries } from '../../objects/joinGeometries.ts'
import { createPaper } from '../../objects/paperSheet.ts'
import { withPlainShadow } from '../../objects/plainShadow.ts'
import { defineObject, type Body, type BodyParts, type Hotspot } from '../../objects/RoomObject.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { TextSheet } from '../../objects/TextSheet.ts'
import { turned } from '../../objects/turned.ts'
import { SOLID } from '../../solidMarks.ts'
import { Spring, type Motor } from '../../springs.ts'
import { drilledDisc, softPlate } from './forms.ts'
import { paintOf, TAPE } from './paints.ts'
import { CORD, cordAt, cordParts, CRADLE, EAR, liftOf, phoneCase, receiverBody, ROCK, rockAfter } from './phoneForm.ts'

/** The front of the case is so far behind the front of the cabinet. */
const Z = -8
/**
 * The plate with the words stands at the left of the phone, as the card does beside the bell in the book room, and it leans back a little. The words are large,
 * because at one pixel for each point of the screen, the plate is only 75 pixels wide.
 */
const PLATE = { x: -118, low: 2.4, z: -16, width: 102, height: 26, depth: 3, lean: -0.12 } as const
const FOOT = { x: 34, width: 7, depth: 17 } as const
const LABEL = { width: 86, height: 22.4, size: 19.5 }
/** Under the pointer, the left end of the receiver comes up, as if a finger was below it. The other end stays in the cradle. */
const PEEK = -0.045
/** The dial lies on the front of the case, which leans back. */
const SLOPE = { y: 34.6, z: -10.4, lean: -0.405, size: 0.84 }
/** The dial, before its size on the case. The holes go counter-clockwise from the 1, and the stop for the finger is between the 1 and the 0. */
const DIAL = { radius: 28.4, hole: 4.2, reach: 20.4, first: 60, step: 27, stop: -29 }
/** The face of the dial. The wheel turns in front of it. */
const FACE_Z = 2.4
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
const NOWHERE: PictureRect = [0, 0, 0, 0]
const CORD_END = CORD[CORD.length - 1] ?? [0, 0, 0]
/** From a plate that stands to one that lies on the top of the cabinet: its front looks up. */
const TO_TOP = at(0, 0, 0).makeRotationX(-Math.PI / 2)
const ON_CASE = at(0, SLOPE.y, SLOPE.z).multiply(at(0, 0, 0).makeRotationX(SLOPE.lean)).multiply(at(0, 0, 0).makeScale(SLOPE.size, SLOPE.size, SLOPE.size))
const ON_PLATE = at(PLATE.x, PLATE.low, PLATE.z).multiply(at(0, 0, 0).makeRotationX(PLATE.lean))

/** An orange telephone of bakelite on the top of the cabinet. It calls the front desk with the reader's card, as the bell in the room of the books. */
class PhoneObject implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  neighbor: DeskBell['neighbor'] = null
  host: DeskBell['host'] = null
  onMove: () => void = () => undefined
  private readonly receiver = new Group()
  private readonly cord: Mesh
  private readonly peek = new Spring(0, 0.0004, tokens['motion.follow'])
  /** The time since the bell in the phone began to ring, or `null` for a quiet phone. */
  private sinceRing: number | null = null
  private readonly motor: Motor
  private readonly material: MeshStandardMaterial
  private label: Mesh | null = null

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    this.material = materials.bellCard
    this.group.position.set(room.bell.x, room.bell.y, Z)
    const [bakelite, chrome, ivory] = [new SolidBuilder(), new SolidBuilder(), new SolidBuilder()]
    // The case stands on a dark sheet, so a thin dark line is below it.
    ivory.add(softPlate({ width: 108, height: 69, depth: 2.6, round: 13, bevel: 0.4, corners: 10, steps: 2 }), at(-54, 0, -3).multiply(TO_TOP), 0.04)
    bakelite.add(phoneCase(), at(0, 0, 0))
    // The handle lies on two buttons. The bakelite has a fork at each side, so the handle can't roll away.
    for (const side of [-1, 1]) {
      chrome.add(turned([[0, 0], [4.6, 0], [4.6, 1.1], [3.6, 1.6], [3.3, 3], [2.4, 3.6], [0, 3.75]]), at(side * CRADLE.x, CRADLE.y - 3.8, CRADLE.z))
      for (const z of [CRADLE.z + 9.5, CRADLE.z - 12.5]) bakelite.add(softPlate({ width: 9, height: 14, depth: 3, round: [4.4, 4.4, 1, 1], bevel: 1.2, corners: 10, steps: 4 }), at(side * CRADLE.x - 4.5, CRADLE.y - 7, z))
    }
    this.addDial(bakelite, chrome, ivory)

    // The receiver lies across the top. Each end has a lid with a groove above it.
    const receiver = new SolidBuilder()
    receiver.add(receiverBody(), at(0, 0, 0))
    const lid = (side: number) => at(side * EAR.x, EAR.y, EAR.z).multiply(at(0, 0, 0).makeScale(1, 1, EAR.flat))
    for (const side of [-1, 1]) receiver.add(turned([[0, 0], [13.2, 0], [15, 0.7], [15.8, 2], [15.8, 2.7], [15.3, 3.1], [15.3, 4], [0, 4]]), lid(side))
    // The upper plug of the cord goes with the receiver.
    receiver.add(turned([[0, -7.4], [1.5, -7.4], [1.9, -7], [2.9, -3], [3.9, -0.6], [3.9, 0.6], [0, 0.6]]), at(-EAR.x, EAR.y, EAR.z), 0.05)

    // The coil of the cord has a dark plug at each end. Its loop lies on the cabinet, and the other part goes with the receiver.
    const { hanging, lying, hinge } = cordParts()
    bakelite.add(lying, at(0, 0, 0))
    const cord = new SolidBuilder()
    cord.add(hanging, at(0, 0, 0))
    ivory.add(turned([[0, -3], [4.6, -3], [4.6, 0.4], [4, 1.6], [2.9, 3.2], [1.9, 7], [1.5, 7.4], [0, 7.4]]), at(CORD_END[0] + 3, CORD_END[1], CORD_END[2]).multiply(at(0, 0, 0).makeRotationZ(Math.PI / 2)), 0.05)
    this.cord = new Mesh(cord.build(), paintOf(materials, 'orange'))
    this.cord.position.copy(hinge)

    // The plate stands on two flat feet.
    chrome.add(softPlate({ ...PLATE, round: 3, bevel: 0.8, corners: 8, steps: 4, crown: 0.2 }), ON_PLATE.clone().multiply(at(-PLATE.width / 2, 0, 0)))
    for (const side of [-1, 1]) chrome.add(softPlate({ width: FOOT.width, height: FOOT.depth, depth: PLATE.low, round: 3, bevel: 0.8, corners: 8, steps: 3 }), at(PLATE.x + side * FOOT.x - FOOT.width / 2, 0, PLATE.z + 6).multiply(TO_TOP))

    // The lights see plain forms.
    const [caseShadow, plateShadow, receiverShadow] = [new SolidBuilder(), new SolidBuilder(), new SolidBuilder()]
    caseShadow.add(phoneCase({ steps: 1, around: 20 }), at(0, 0, 0))
    plateShadow.add(softPlate({ width: PLATE.width - 1, height: PLATE.height - 0.6, depth: PLATE.depth - 0.4, round: 3, bevel: 0.4, corners: 3, steps: 1 }), ON_PLATE.clone().multiply(at(0.5 - PLATE.width / 2, 0, 0.1)))
    receiverShadow.add(receiverBody({ steps: 10, around: 16 }), at(0, 0, 0))
    // The lids go into the ear pieces, so no light comes through between the two.
    for (const side of [-1, 1]) receiverShadow.add(turned([[0, 0.4], [15, 0.8], [15, 6], [0, 6]], 20), lid(side))
    this.receiver.add(withPlainShadow(receiver.build(), [receiverShadow.build()], paintOf(materials, 'orange')))
    this.group.add(
      withPlainShadow(chrome.build(), [plateShadow.build()], paintOf(materials, 'chrome')),
      withPlainShadow(bakelite.build(), [caseShadow.build()], paintOf(materials, 'orange')),
      new Mesh(ivory.build(), paintOf(materials, 'ivory')), this.receiver, this.cord,
    )
    this.group.traverse((object) => {
      object.receiveShadow = true
      object.userData[SOLID] = true
    })
    const { position } = this.group
    this.hotspot = { order: 1, box: new Box3(position.clone().add(new Vector3(PLATE.x - PLATE.width / 2 - 2, 0, -78)), position.clone().add(new Vector3(62, 97, 4))), onHover: this.answer }
  }

  private addDial(bakelite: SolidBuilder, chrome: SolidBuilder, ivory: SolidBuilder) {
    const add = (builder: SolidBuilder, geometry: BufferGeometry, z: number, tint?: number) => { builder.add(geometry, ON_CASE.clone().multiply(facing(0, 0, z)), tint) }
    // The case has a round collar for the dial, because its front is a little convex.
    add(bakelite, turned([[36.6, -7], [36.4, -0.6], [35.8, 0.3], [34.6, 0.6], [33, 0.6]]), 0)
    // The dark face of the dial lies in the collar, and a chrome ring is around it. The digits are on it, see `print`.
    add(ivory, turned([[32, 0], [32, 1.7], [31.2, 2.4], [0, 2.4]]), 0, 0.022)
    add(chrome, turned([[34.4, -0.4], [34.2, 1.2], [33.4, 2], [32.4, 1.9], [31.9, 1]]), 0)
    // The stop for the finger is a bent strip of black steel. It starts outside of the wheel and goes over it.
    const stop = ON_CASE.clone().multiply(at(0, 0, 0).makeRotationZ((DIAL.stop * Math.PI) / 180))
    ivory.add(softPlate({ width: 15.4, height: 3.6, depth: 1.5, round: 1.7, bevel: 0.7, corners: 6, steps: 3 }), stop.clone().multiply(at(17.4, -1.8, WHEEL_Z + 2.4)), 0.05)
    ivory.add(softPlate({ width: 2, height: 3.6, depth: WHEEL_Z + 3, round: 0.6, bevel: 0.3, corners: 4, steps: 2 }), stop.clone().multiply(at(30.6, -1.8, 0)), 0.05)
    // The wheel with the finger holes is in front of the face. A phone that rings doesn't turn its dial, so it is one drawing with the other chrome.
    const first = (DIAL.first * Math.PI) / 180
    chrome.add(drilledDisc({ radius: DIAL.radius, inner: 10, depth: 1.6, crown: 0.3, holes: { reach: DIAL.reach, radius: DIAL.hole, first, step: (DIAL.step * Math.PI) / 180, count: 10 }, parts: 28 }), ON_CASE.clone().multiply(at(0, 0, WHEEL_Z)))
    add(chrome, turned([[13, 1.6], [12.8, 2.4], [12, 2.8], [11.2, 2.4]]), WHEEL_Z)
    add(bakelite, turned([[11.6, 1.6], [11.4, 2.3], [9, 2.9], [5, 3.25], [0, 3.35]]), WHEEL_Z)
  }

  print(density: number) {
    const digits = DIGITS.map((text) => ({ width: DIGIT.side, height: DIGIT.side, text, size: DIGIT.size, font: 'font.label', tape: TAPE, lines: 1 }) as const)
    const others = this.neighbor ? [this.neighbor.text()] : []
    // The words are small, and the reader comes near to them.
    const sheet = new TextSheet([{ ...LABEL, text: t('desk.bell.tent'), font: 'font.label', tape: TAPE, lines: 1 }, ...others, ...digits], density * 2)
    if (!this.host) throw new Error('The words of the telephone are in the picture of the television set.')
    this.host.hostWords(sheet, (picture, rects) => { this.lay(picture, rects, others.length) })
  }

  /** The words are at another place of the picture. */
  private lay(picture: Texture, rects: readonly PictureRect[], others: number) {
    if (this.label) {
      this.group.remove(this.label)
      this.label.geometry.dispose()
    }
    const rectOf = (index: number) => rects[index] ?? NOWHERE
    if (!this.material.map) this.material.needsUpdate = true
    this.material.map = picture
    const papers = [createPaper(LABEL.width, LABEL.height, rectOf(0)).translate(0, (PLATE.height + LABEL.height) / 2, PLATE.depth + 0.3).applyMatrix4(ON_PLATE)]
    for (const hole of DIGITS.keys()) {
      const [x, y] = placeOfHole(hole)
      papers.push(createPaper(DIGIT.side, DIGIT.side, rectOf(1 + others + hole)).translate(x, y + DIGIT.side / 2, FACE_Z + DIGITS_MM).applyMatrix4(ON_CASE))
    }
    this.label = new Mesh(joinGeometries(papers), this.material)
    // The box of the geometry has the dial in it. This is the place of the words alone.
    this.label.geometry.userData['words'] = new Box3().setFromObject(new Mesh(papers[0]))
    for (const paper of papers) paper.dispose()
    this.label.receiveShadow = true
    this.group.add(this.label)
    this.neighbor?.onPrint(rectOf(1))
  }

  private readonly answer = (isHovered: boolean) => {
    this.peek.aim(isHovered ? PEEK : 0)
    this.motor.start(this.step)
  }

  /** The bell in the phone shakes the receiver in the cradle. */
  ring() {
    // The receiver lies on both buttons after the call. A pointer that is still on the phone lifts it only when it comes back.
    this.peek.aim(0)
    if (prefersReducedMotion()) {
      this.motor.start(this.step)
      return
    }
    this.sinceRing = 0
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const isPeeking = this.peek.step(seconds)
    if (this.sinceRing !== null) {
      this.sinceRing += seconds
      if (this.sinceRing >= ROCK.seconds) this.sinceRing = null
    }
    const angle = rockAfter(this.sinceRing ?? 0) + this.peek.value
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
    // The receiver turns, and it is always so high that one of its ends lies in the cradle.
    const high = liftOf(angle)
    this.receiver.rotation.z = angle
    this.receiver.position.set(CRADLE.y * sin, high + CRADLE.y * (1 - cos), 0)
    // The upper end of the cord stays in its plug, so the coils open and close, and the cord leans.
    const { stretch, lean } = cordAt(angle)
    this.cord.scale.y = stretch
    this.cord.rotation.z = lean
    this.onMove()
    return isPeeking || this.sinceRing !== null
  }

  dispose() {
    this.motor.stop(this.step)
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

export const phone = defineObject({ ...deskBell, isMover: true, create: (parts) => new PhoneObject(parts) })
