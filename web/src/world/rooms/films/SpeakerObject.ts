import { Box3, Group, Mesh, Vector3 } from 'three'
import { tokens } from '../../../design/design.ts'
import { bell } from '../../objects/BellObject.ts'
import { addScrew, at, facing } from '../../objects/parts.ts'
import { defineObject, type Body, type BodyParts, type Hotspot } from '../../objects/RoomObject.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { turned } from '../../objects/turned.ts'
import { SOLID } from '../../solidMarks.ts'
import { Spring, type Motor } from '../../springs.ts'
import { addSoftBlock, hoop, softPlate } from './forms.ts'
import { paintOf } from './paints.ts'
import { THREAD, weave } from './weave.ts'

const CASE = { width: 84, height: 50, depth: 46, front: -8 }
/** From the right end of the cabinet to the middle of the case. */
const FROM_RIGHT_MM = 78
/** The openings between the slats, and the way of the slide behind them. */
const SLOTS = { count: 6, left: -34, pitch: 7.4, width: 4 }
const KNOB = { x: 25, y: 25 }
const TURN = 2.2
/** Under the pointer, the knob turns by this part of its way to the other position. */
const PEEK = 0.09

/** The loudspeaker of a small cinema on the cabinet: the switch for the sounds. Its knob turns, and a slide of dark walnut closes the cloth behind the openings when the room is silent. */
class SpeakerObject implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  onMove: () => void = () => undefined
  private readonly knob = new Group()
  private readonly slide: Mesh
  private readonly open = new Spring(1, 0.004, tokens['motion.settle'])
  private readonly peek = new Spring(0, 0.002, tokens['motion.follow'])
  private readonly motor: Motor
  private isFirst = true
  private isHovered = false

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    const { width, height, depth, front } = CASE
    this.group.position.set(room.bookcase.right - FROM_RIGHT_MM, room.bookcase.top, front)
    const wood = new SolidBuilder()
    const brass = new SolidBuilder()
    // The cloth, and in a dark tone the inside and the feet.
    const cloth = new SolidBuilder()
    const [left, wall] = [-width / 2, 4]
    // A case of walnut, open at the front, on two feet of rubber.
    // One bent strip, so the grain goes around the corners.
    wood.add(hoop({ width, height, depth, wall, round: 6, bevel: 1.2 }), at(left, 2, -depth), 1, 71)
    // Its back. Without it, the light of the lamp goes through the frame, and the shadow on the wall is an empty ring.
    wood.block({ x: left + 2.8, y: 4.8, z: -depth + 0.8, width: width - 5.6, height: height - 5.6, depth: 2, bevel: 0.3, grain: 'x', seed: 72 })
    cloth.block({ x: left + 2, y: 4, z: -depth, width: width - 4, height: height - 4, depth: depth - 12, bevel: 0.4, grain: 'x', seed: 1, tint: 0.08 })
    // The cloth of the loudspeaker, behind the slide.
    const [wide, tall] = [SLOTS.count * SLOTS.pitch + 5, height - 9]
    cloth.block({ x: SLOTS.left - 4, y: 7, z: -9.4, width: wide, height: tall, depth: 1.2, bevel: 0.2, grain: 'x', seed: 2, tint: 0.16 })
    cloth.add(weave(Math.floor(wide / THREAD.warp), Math.floor(tall / THREAD.weft)), at(SLOTS.left - 4, 7, -8.2), (x) => {
      // The bars keep the light away from the cloth beside them, so a soft sheen goes down the middle of each opening.
      const across = (((x - 4) % SLOTS.pitch) + SLOTS.pitch) % SLOTS.pitch / SLOTS.width
      return across < 1 ? 0.5 + 0.75 * Math.sin(across * Math.PI) : 0.5
    })
    for (const x of [-30, 24]) addSoftBlock(cloth, { x, y: 0, z: -30, width: 6, height: 2.6, depth: 22, bevel: 1, grain: 'x', seed: 1, tint: 0.1 })
    // The front of brass sheet with upright openings.
    const [low, high] = [9, height - 5]
    for (let slot = 0; slot <= SLOTS.count; slot++) {
      const x = SLOTS.left + slot * SLOTS.pitch
      brass.block({ x: x - (SLOTS.pitch - SLOTS.width), y: low, z: -4.4, width: SLOTS.pitch - SLOTS.width, height: high - low, depth: 1.6, bevel: 0.6, grain: 'y', seed: 4, crown: 0.24 })
    }
    // The two rails end under the plate of the knob.
    for (const y of [6, high]) brass.block({ x: left + wall, y, z: -4.4, width: 52, height: 3, depth: 1.8, bevel: 0.6, grain: 'x', seed: 5, crown: 0.2 })
    brass.plate({ x: 11, y: 5.8, z: -5, width: 26.4, height: height - 7.6, depth: 2.6, bevel: 0.8, round: 2.4, corners: 8, crown: 0.05 })
    for (const y of [11.4, height - 6.4]) addScrew(brass, KNOB.x - 1, y, -2.4, 1.4, y)
    const slide = new SolidBuilder()
    for (let slot = 0; slot < SLOTS.count; slot++) slide.block({ x: SLOTS.left + slot * SLOTS.pitch + 0.1, y: low - 1, z: -6.6, width: SLOTS.width - 0.2, height: high - low + 2, depth: 1.4, bevel: 0.45, grain: 'y', seed: 21 + slot, tint: 0.62, crown: 0.22 })
    this.slide = new Mesh(slide.build(), materials.veneer)
    const knob = new SolidBuilder()
    knob.add(turned([[9.6, 0], [10, 1], [9.6, 2.4], [8, 3], [7.6, 8.4], [7.2, 9.6], [6, 10.3], [0, 10.5]], 72, 2), facing(0, 0, 0))
    // The mark is a dark line in the lacquer.
    knob.add(softPlate({ width: 1.3, height: 4.6, depth: 0.6, round: 0.6, bevel: 0.25, corners: 5, steps: 2 }), at(-0.65, 1.2, 10.2), 0.12)
    this.knob.add(new Mesh(knob.build(), paintOf(materials, 'orange')))
    this.knob.position.set(KNOB.x - 1, KNOB.y, -2.2)
    const box = new Mesh(wood.build(), materials.veneer)
    this.group.add(box, new Mesh(brass.build(), materials.plainBrass), new Mesh(cloth.build(), paintOf(materials, 'grille')), this.slide, this.knob)
    this.group.traverse((object) => {
      object.receiveShadow = true
      object.userData[SOLID] = true
    })
    // The small parts lie on this one, so nobody sees their shadows.
    box.castShadow = true
    const { position } = this.group
    this.hotspot = { order: 1, box: new Box3(position.clone().add(new Vector3(left - 3, 0, -depth)), position.clone().add(new Vector3(-left + 3, height + 4, 10))), onHover: this.answer }
    this.show()
  }

  setOn(isOn: boolean) {
    if (!this.isFirst && this.open.target === Number(isOn)) return
    this.open.aim(Number(isOn))
    if (this.isFirst) this.open.jump(this.open.target)
    this.isFirst = false
    this.lean()
    this.motor.start(this.step)
  }

  private readonly answer = (isHovered: boolean) => {
    this.isHovered = isHovered
    this.lean()
    this.motor.start(this.step)
  }

  /** The knob leans to the position that a press gives it. */
  private lean() {
    this.peek.aim(this.isHovered ? (this.open.target === 1 ? -PEEK : PEEK) : 0)
  }

  /** The hand is at the knob. The knob turns with the change of `setOn`. */
  ring() {
    this.motor.start(this.step)
  }

  private show() {
    const { value } = this.open
    this.knob.rotation.z = (0.5 - value - this.peek.value) * TURN
    // Open, each part of the slide is behind the bar beside it.
    this.slide.position.x = -value * SLOTS.width * 0.82
  }

  private readonly step = (seconds: number): boolean => {
    const isTurning = this.open.step(seconds)
    const isMoving = this.peek.step(seconds) || isTurning
    this.show()
    this.onMove()
    return isMoving
  }

  dispose() {
    this.motor.stop(this.step)
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

export const speaker = defineObject({ ...bell, isMover: true, create: (parts) => new SpeakerObject(parts) })
