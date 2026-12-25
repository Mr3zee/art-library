import { Box3, Group, Mesh, Vector3 } from 'three'
import { tokens } from '../../../design/design.ts'
import { bell } from '../../objects/BellObject.ts'
import { addScrew, facing } from '../../objects/parts.ts'
import { defineObject, type Body, type BodyParts, type Hotspot } from '../../objects/RoomObject.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { turned } from '../../objects/turned.ts'
import { SOLID } from '../../solids.ts'
import { Spring, type Motor } from '../../springs.ts'
import { paintOf } from './paints.ts'

const CASE = { width: 84, height: 50, depth: 46, front: -8 }
/** From the right end of the cabinet to the middle of the case. */
const FROM_RIGHT_MM = 78
/** The openings between the slats, and the way of the slide behind them. */
const SLOTS = { count: 6, left: -34, pitch: 7.4, width: 4 }
const KNOB = { x: 25, y: 25 }
const TURN = 2.2

/** The loudspeaker of a small cinema on the cabinet: the switch for the sounds. Its knob turns, and an ivory slide closes the openings when the room is silent. */
class SpeakerObject implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  onMove: () => void = () => undefined
  private readonly knob = new Group()
  private readonly slide: Mesh
  private readonly open = new Spring(1, 0.004, tokens['motion.settle'])
  private readonly motor: Motor
  private isFirst = true

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    const { width, height, depth, front } = CASE
    this.group.position.set(room.bookcase.right - FROM_RIGHT_MM, room.bookcase.top, front)
    const wood = new SolidBuilder()
    const dark = new SolidBuilder()
    const brass = new SolidBuilder()
    const [left, wall] = [-width / 2, 4]
    // A box of walnut, open at the front, on two feet of rubber.
    for (const x of [left, -left - wall]) wood.block({ x, y: 2, z: -depth, width: wall, height, depth, bevel: 1.4, grain: 'y', seed: 51 })
    for (const y of [2, 2 + height - wall]) wood.block({ x: left, y, z: -depth, width, height: wall, depth, bevel: 1.4, grain: 'x', seed: 53 })
    dark.block({ x: left + 2, y: 4, z: -depth, width: width - 4, height: height - 4, depth: depth - 12, bevel: 0.4, grain: 'x', seed: 1, tint: 0.5 })
    for (const x of [-30, 24]) dark.block({ x, y: 0, z: -30, width: 6, height: 2.4, depth: 22, bevel: 0.6, grain: 'x', seed: 1 })
    // The front of brass sheet with upright openings.
    const [low, high] = [9, height - 5]
    for (let slot = 0; slot <= SLOTS.count; slot++) {
      const x = SLOTS.left + slot * SLOTS.pitch
      brass.block({ x: x - (SLOTS.pitch - SLOTS.width), y: low, z: -4.4, width: SLOTS.pitch - SLOTS.width, height: high - low, depth: 1.6, bevel: 0.6, grain: 'y', seed: 4, crown: 0.24 })
    }
    for (const y of [6, high]) brass.block({ x: left + wall, y, z: -4.4, width: width - 2 * wall, height: 3, depth: 1.8, bevel: 0.6, grain: 'x', seed: 5, crown: 0.2 })
    brass.plate({ x: 11, y: 7, z: -5, width: 26, height: height - 9, depth: 2.6, bevel: 0.8, round: 2.4, corners: 3 })
    for (const y of [11.4, height - 6.4]) addScrew(brass, KNOB.x - 1, y, -2.4, 1.4, y)
    const slide = new SolidBuilder()
    for (let slot = 0; slot < SLOTS.count; slot++) slide.block({ x: SLOTS.left + slot * SLOTS.pitch + 0.1, y: low - 1, z: -6.6, width: SLOTS.width - 0.2, height: high - low + 2, depth: 1.4, bevel: 0.3, grain: 'y', seed: 6 })
    this.slide = new Mesh(slide.build(), paintOf(materials, 'ivory'))
    const knob = new SolidBuilder()
    knob.add(turned([[9.6, 0], [10, 1], [9.6, 2.4], [8, 3], [7.6, 9], [6.8, 10], [0, 10.4]], 40, 2), facing(0, 0, 0))
    this.knob.add(new Mesh(knob.build(), materials.hand))
    const mark = new SolidBuilder()
    mark.block({ x: -0.7, y: 1.4, z: 9.6, width: 1.4, height: 5, depth: 1, bevel: 0.2, grain: 'y', seed: 1 })
    this.knob.add(new Mesh(mark.build(), paintOf(materials, 'ivory')))
    this.knob.position.set(KNOB.x - 1, KNOB.y, -2.2)
    const box = new Mesh(wood.build(), materials.wood)
    this.group.add(box, new Mesh(dark.build(), materials.rubber), new Mesh(brass.build(), materials.brass), this.slide, this.knob)
    this.group.traverse((object) => {
      object.receiveShadow = true
      object.userData[SOLID] = true
    })
    // The small parts lie on this one, so nobody sees their shadows.
    box.castShadow = true
    const { position } = this.group
    this.hotspot = { order: 1, box: new Box3(position.clone().add(new Vector3(left - 3, 0, -depth)), position.clone().add(new Vector3(-left + 3, height + 4, 10))) }
    this.show()
  }

  setOn(isOn: boolean) {
    if (!this.isFirst && this.open.target === Number(isOn)) return
    this.open.aim(Number(isOn))
    if (this.isFirst) this.open.jump(this.open.target)
    this.isFirst = false
    this.motor.start(this.step)
  }

  /** The hand is at the knob. The knob turns with the change of `setOn`. */
  ring() {
    this.motor.start(this.step)
  }

  private show() {
    const { value } = this.open
    this.knob.rotation.z = (0.5 - value) * TURN
    // Open, each part of the slide is behind the bar beside it.
    this.slide.position.x = -value * SLOTS.width * 0.82
  }

  private readonly step = (seconds: number): boolean => {
    const isMoving = this.open.step(seconds)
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
