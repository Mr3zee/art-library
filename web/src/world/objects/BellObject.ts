import { Box3, Group, MathUtils, Mesh, SphereGeometry, Vector3 } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound, setSoundOn } from '../../sound/player.ts'
import { behind } from '../room.ts'
import { Spring, type Motor } from '../springs.ts'
import { addScrew, at, WALL_Z } from './parts.ts'
import { defineObject, type Body, type BodyParts, type Hotspot, type Public } from './RoomObject.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { turned } from './turned.ts'

const RING_SPEED = 9
const SHAKE = { ...tokens['motion.swing'], duration: tokens['motion.shake'] / 1000 }

/** The brass bell on the wall: the switch for the sounds. A felt hood over the bell means that the room is silent. */
export class BellObject implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  private readonly body = new Group()
  private readonly clapper = new Group()
  private readonly hood: Mesh
  private readonly swing = new Spring(0, 0.003, SHAKE)
  private readonly late = new Spring(0, 0.003, SHAKE)
  private readonly open = new Spring(1, 0.01, tokens['motion.settle'])
  private readonly motor: Motor
  private isFirst = true
  onMove: () => void = () => undefined

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    const place = behind(room, room.bell.x, room.bell.y, WALL_Z + 36)
    this.group.position.copy(place)
    const bell = new SolidBuilder()
    // Two engraved double lines run around the bell, and the lip is thick.
    bell.add(
      turned(
        [
          [15.4, -31.6], [17.6, -31.4], [18.6, -30.2], [18.4, -28.8], [16.8, -27.2], [15.6, -25.6], [15.2, -25.5], [15.1, -24.9], [14.7, -24.8], [14.6, -24.2], [14.1, -23.9],
          [12.9, -20], [12, -15.6], [11.6, -15.5], [11.5, -14.9], [11.1, -14.8], [11, -14.2], [10.6, -13.8], [9.6, -9.8], [7.6, -6.8], [5, -5.4], [3, -4.8], [2.6, -3], [3.6, -1.6], [3.8, 0], [2.8, 1.6], [0, 2.2],
        ],
        72,
        2,
      ),
      at(0, 0, 0),
    )
    const tongue = new SolidBuilder()
    tongue.add(turned([[0, -37.4], [2.6, -36.6], [3.7, -34.2], [2.8, -31.6], [1.2, -30], [0.9, -20], [0, -20]], 28), at(0, 0, 0))
    const bracket = new SolidBuilder()
    bracket.plate({ x: -10, y: -8, z: -36, width: 20, height: 38, depth: 2.6, bevel: 1.2, round: 5 })
    bracket.plate({ x: -6.6, y: -4.6, z: -34, width: 13.2, height: 31.2, depth: 2.2, bevel: 1, round: 3.4, crown: 0.24 })
    bracket.block({ x: -2.4, y: 3.6, z: -34, width: 4.8, height: 4.4, depth: 37, bevel: 1.6, grain: 'z', seed: 3, crown: 0.2 })
    bracket.add(new SphereGeometry(3.4, 20, 14), at(0, 5.8, 3.6))
    for (const y of [-1, 21]) addScrew(bracket, 0, y, -31.6, 2, y)
    this.hood = new Mesh(
      turned([[21, -34.2], [21.8, -33], [21.4, -31.6], [18.8, -26], [16, -19], [14, -12], [11.4, -6], [6.4, -1.6], [3.6, 1.8], [0, 3.2]], 56),
      materials.felt,
    )
    this.clapper.add(new Mesh(tongue.build(), materials.brass))
    this.body.add(new Mesh(bell.build(), materials.hand), this.clapper, this.hood)
    this.group.add(new Mesh(bracket.build(), materials.brass), this.body)
    this.group.traverse((object) => {
      object.castShadow = true
      object.receiveShadow = true
    })
    this.hotspot = {
      order: 1,
      box: new Box3(place.clone().sub(new Vector3(25, 42, 20)), place.clone().add(new Vector3(25, 32, 20))),
    }
  }

  setOn(isOn: boolean) {
    if (!this.isFirst && this.open.target === (isOn ? 1 : 0)) return
    this.open.aim(isOn ? 1 : 0)
    if (this.isFirst) this.open.jump(this.open.target)
    this.isFirst = false
    this.motor.start(this.step)
  }

  ring() {
    this.swing.push(MathUtils.degToRad(tokens['motion.swing-angle']) * RING_SPEED)
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const isSwinging = this.swing.step(seconds)
    this.late.aim(-this.swing.velocity * 0.04)
    const isKnocking = this.late.step(seconds)
    const isOpening = this.open.step(seconds)
    this.body.rotation.z = this.swing.value
    this.clapper.rotation.z = this.late.value
    // The hood goes up and becomes small until it is gone.
    this.hood.position.y = this.open.value * 26
    this.hood.scale.setScalar(Math.max(0.001, 1 - this.open.value))
    this.hood.visible = this.open.value < 0.99
    this.onMove()
    return isSwinging || isKnocking || isOpening
  }

  dispose() {
    this.motor.stop(this.step)
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

export const bell = defineObject<Public<BellObject>>({
  create: (parts) => new BellObject(parts),
  update: (body, { settings }) => {
    body.setOn(settings.isSoundOn)
  },
  describe: (body, { settings, settingsModel }) => [
    {
      role: 'switch',
      name: 'bell',
      label: 'Sounds',
      isOn: settings.isSoundOn,
      hotspot: () => body?.hotspot ?? null,
      use: () => {
        settingsModel.toggleSound()
        if (!settings.isSoundOn) void setSoundOn(true).then(() => {
          playSound('cord')
        })
        body?.ring()
      },
    },
  ],
})
