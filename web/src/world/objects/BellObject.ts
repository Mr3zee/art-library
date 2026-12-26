import { Box3, Group, MathUtils, Mesh, TorusGeometry, Vector3 } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound, setSoundOn } from '../../sound/player.ts'
import { behind } from '../room.ts'
import { Spring, type Motor } from '../springs.ts'
import { addScrew, at, facing, WALL_Z } from './parts.ts'
import { defineObject, type Body, type BodyParts, type Hotspot, type Public } from './RoomObject.ts'
import { RolledHood } from './rolledHood.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { turned } from './turned.ts'

const RING_SPEED = 9
const SHAKE = { ...tokens['motion.swing'], duration: tokens['motion.shake'] / 1000 }

/** The arm goes through the loop of the bell. The loop hangs on the upper side of the arm, between two collars. */
export const ARM = { y: 6.1, radius: 2.1 }
export const LOOP = { y: 5.8, radius: 3.5, wire: 1.1 }
/** The front of the plate on the wall. */
const PLATE_Z = -31.8

/** The brass bell on the wall: the switch for the sounds. A felt hood over the bell means that the room is silent. In a room with
 * sounds, the hood is rolled up around the shoulder of the bell. */
export class BellObject implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  private readonly body = new Group()
  private readonly clapper = new Group()
  private readonly hood = new RolledHood()
  private readonly swing = new Spring(0, 0.003, SHAKE)
  private readonly late = new Spring(0, 0.003, SHAKE)
  private readonly cover = new Spring(0, 0.004, tokens['motion.shelf'])
  private readonly motor: Motor
  private isFirst = true
  /** The state of the hood in its geometry. */
  private coverShown = 0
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
          [12.9, -20], [12, -15.6], [11.6, -15.5], [11.5, -14.9], [11.1, -14.8], [11, -14.2], [10.6, -13.8], [9.6, -9.8], [7.6, -6.8], [5, -5.4], [3, -4.8],
        ],
        64,
        2,
      ),
      at(0, 0, 0),
    )
    // The neck is thin, so it has fewer parts around it and more along its outline.
    bell.add(turned([[3, -4.8], [2.6, -3], [3.6, -1.6], [3.8, 0], [2.8, 1.6], [0, 2.2]], 36, 5), at(0, 0, 0))
    bell.add(new TorusGeometry(LOOP.radius, LOOP.wire, 10, 32), at(0, LOOP.y, 0))
    const tongue = new SolidBuilder()
    tongue.add(turned([[0, -37.4], [1.5, -37.2], [2.9, -36.3], [3.7, -34.2], [2.8, -31.6], [1.2, -30], [0.9, -20], [0, -20]], 28, 2), at(0, 0, 0))
    const bracket = new SolidBuilder()
    bracket.plate({ x: -10, y: -8, z: -36, width: 20, height: 38, depth: 2.6, bevel: 1.2, round: 5, corners: 8 })
    bracket.plate({ x: -6.6, y: -4.6, z: -34, width: 13.2, height: 31.2, depth: 2.2, bevel: 1, round: 3.4, crown: 0.24, corners: 7 })
    bracket.add(
      turned(
        [[5.2, 0], [5.2, 1], [4.4, 1.8], [2.8, 3.4], [2.2, 6], [2, 14], [2.1, 26], [3.4, 27.2], [3.4, 28.6], [ARM.radius, 29.4], [ARM.radius, 34.2], [3.4, 35], [3.4, 36.4], [2, 37.4], [2.4, 38.2], [3.5, 40.6], [3.1, 42.5], [1.7, 43.7], [0, 44]],
        30,
        2,
      ),
      facing(0, ARM.y, PLATE_Z),
    )
    for (const y of [-1, 21]) addScrew(bracket, 0, y, -31.6, 2, y)
    this.clapper.add(new Mesh(tongue.build(), materials.brass))
    // The bell swings around the arm.
    const hanging = new Group()
    hanging.position.y = -ARM.y
    hanging.add(new Mesh(bell.build(), materials.hand), this.clapper, new Mesh(this.hood.geometry, materials.felt))
    this.body.position.y = ARM.y
    this.body.add(hanging)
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
    if (!this.isFirst && this.cover.target === (isOn ? 0 : 1)) return
    this.cover.aim(isOn ? 0 : 1)
    if (this.isFirst) this.cover.jump(this.cover.target)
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
    const isCovering = this.cover.step(seconds)
    this.body.rotation.z = this.swing.value
    this.clapper.rotation.z = this.late.value
    if (this.coverShown !== this.cover.value) {
      this.coverShown = this.cover.value
      this.hood.set(MathUtils.clamp(this.coverShown, 0, 1))
    }
    this.onMove()
    return isSwinging || isKnocking || isCovering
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
