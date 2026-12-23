import {
  Box3,
  CatmullRomCurve3,
  Group,
  MathUtils,
  Mesh,
  Object3D,
  PlaneGeometry,
  PointLight,
  SphereGeometry,
  SpotLight,
  TubeGeometry,
  Vector3,
  type Scene,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import type { Materials } from '../materials/materials.ts'
import type { Room } from '../room.ts'
import { Spring, type Motor } from '../springs.ts'
import { addScrew, at } from './furniture.ts'
import { defineObject, type Body, type BodyParts, type Hotspot, type RoomState } from './RoomObject.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { turned } from './turned.ts'

const SHADE = { radius: 60, height: 42 }
const LAMP_Z = 24
const CORD_MM = 34
/** The part of the lamp that is always below the upper edge of the furniture view. */
const VISIBLE_MM = 74
/** The lamp hangs free: it needs about three swings to come to rest, and a swing loses little of its motion. */
const SWING_SECONDS = tokens['motion.lamp'] / 3300
const SWING_DAMPING = 0.2
/** The start speed that pulls the cord as far as the token. */
const CORD_SPEED = 26
/** How far the light goes when the lamp is at its largest angle, in parts of `light.sway`. */
const SWAY = 2.4
const GLOW = 30_000
const FIRE = 60_000
/** A page without a shadow is brighter than this, as a color of the screen from 0 to 1. */
const INK_TONE = { lamp: 0.7, moon: 0.45 }
/** A small fire that the reader holds. The place is in millimeters. */
export interface Fire {
  x: number
  y: number
  z: number
  level: number
  dark: number
}

/** The switch of the light: it goes out fast, and then the eye gets used to the night. */
const SNAP = { duration: tokens['motion.light'] / 2600, bounce: 0 }
const WARM_UP = { duration: tokens['motion.light'] / 1000, bounce: tokens['motion.settle'].bounce }
const DAWN = { duration: tokens['motion.light'] / 550, bounce: 0 }

/**
 * The pendant lamp and the light of the room. There is one light with shadows. With the lamp on, it is the warm light
 * of the lamp from the upper right. With the lamp off, it is the pale light of the night from the left.
 */
export class LampObject implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  private readonly body = new Group()
  private readonly string = new Group()
  private readonly key: SpotLight
  private readonly glow: PointLight
  private readonly swing = new Spring(0, 0.0012, { duration: SWING_SECONDS, bounce: 1 - SWING_DAMPING })
  private readonly pull = new Spring(0, 0.1, tokens['motion.swing'])
  private readonly light = new Spring(0, 0.005, WARM_UP)
  private readonly materials: Materials
  private readonly motor: Motor
  private readonly beams: Record<'lamp' | 'moon', Beam>
  private mode: 'lamp' | 'moon' = 'moon'
  private wanted: 'lamp' | 'moon' = 'moon'
  private scene: Scene | null = null
  private readonly drop: number
  private fire: Fire | null = null
  onMove: () => void = () => undefined
  private readonly listeners = new Set<() => void>()

  constructor({ materials, room, motor }: BodyParts) {
    this.materials = materials
    this.motor = motor
    const top = room.lamp.top
    this.drop = top - room.height + VISIBLE_MM - SHADE.height
    this.beams = { lamp: aim(room, 'lamp'), moon: aim(room, 'moon') }

    this.key = new SpotLight(tokens['color.light'], 0, 0, 0.8, 0.55, 2)
    this.key.castShadow = true
    this.key.shadow.bias = -0.0008
    this.key.shadow.normalBias = 2.6
    this.key.shadow.radius = tokens['light.shadow-softness']
    this.key.target = new Object3D()
    this.glow = new PointLight(tokens['color.light'], 0, room.height * 1.2, 2)
    this.glow.position.set(room.lamp.x, top - this.drop - SHADE.height - 6, LAMP_Z + 8)
    this.group.add(this.key, this.key.target, this.glow, this.body)

    this.build(room)
    const y = top - this.drop
    this.hotspot = {
      order: 2,
      box: new Box3(new Vector3(room.lamp.x - SHADE.radius - 4, y - SHADE.height - CORD_MM - 4, LAMP_Z - 10), new Vector3(room.lamp.x + SHADE.radius + 4, y + 30, LAMP_Z + 20)),
    }
    this.point()
    this.apply()
  }

  private build(room: Room) {
    const { materials, body, drop } = this
    const { radius, height } = SHADE
    body.position.set(room.lamp.x, room.lamp.top, LAMP_Z)
    const shape = (profile: readonly (readonly [number, number])[]) => turned([...profile].reverse(), 96).translate(0, -drop, 0)
    body.add(
      new Mesh(
        shape([[12, 0], [15.6, -1.6], [19, -5.4], [25, -9.4], [34, -14], [43.6, -20.6], [51.4, -28.6], [56.6, -36.4], [radius, -height]]),
        materials.enamel,
      ),
      // The white enamel shows at the rim.
      new Mesh(
        shape([[radius - 0.4, -height + 0.6], [radius + 1.5, -height - 0.3], [radius + 2.2, -height - 1.5], [radius + 1.5, -height - 2.7], [radius - 0.6, -height - 3]]),
        materials.enamelRim,
      ),
      new Mesh(shape([[radius - 0.4, -height - 2.4], [55, -37.4], [49.8, -29.8], [42.2, -22], [33, -15.6], [24, -11], [10, -8]]), materials.enamelInside),
      new Mesh(new SphereGeometry(11, 32, 22).applyMatrix4(at(0, -drop - 29, 0)), materials.bulb),
    )
    const brass = new SolidBuilder()
    // The fitting: a ribbed cap, a gallery with three screws, and the socket.
    brass.add(
      turned(
        [[13.4, -1.4], [14.8, 0], [14.8, 2.2], [13, 3], [12.4, 5], [9.4, 7.4], [8.6, 9], [9.4, 10], [9.4, 11.4], [8.6, 12.4], [9.4, 13.4], [9.4, 14.8], [8.4, 16], [6, 18.4], [4.6, 23], [4.8, 25], [3.4, 27], [2.4, 31], [0, 31.4]],
        48,
      ),
      at(0, -drop, 0),
    )
    for (const angle of [-0.9, 0.1, 1.1]) {
      const x = Math.sin(angle) * 14.6
      addScrew(brass, x, -drop + 1.1, Math.cos(angle) * 14.6, 1.5, angle)
    }
    brass.add(turned([[4.6, -20], [6.4, -19], [6.4, -10], [8, -9]], 32), at(0, -drop, 0))
    body.add(new Mesh(brass.build(), materials.brass))
    body.add(new Mesh(braid(drop - 30), materials.cord))
    const halo = new Mesh(new PlaneGeometry(300, 300), materials.halo)
    halo.position.set(0, -drop - height + 4, 14)
    halo.renderOrder = 3
    body.add(halo)

    const chain = new SolidBuilder()
    const count = Math.round(CORD_MM / 2.7)
    for (let index = 0; index < count; index++) chain.add(new SphereGeometry(1.05, 10, 8), at(0, -index * 2.7, 0))
    chain.add(turned([[0, -11], [1.6, -10.8], [3.2, -9.4], [4.2, -6.6], [3.8, -4.2], [2.2, -2.4], [1.5, -1.6], [2.2, -0.8], [1.4, 0.6], [0, 1]], 28), at(0, -CORD_MM, 0))
    this.string.add(new Mesh(chain.build(), materials.brass))
    this.string.position.set(radius * 0.42, -drop - height * 0.72, radius * 0.42)
    body.add(this.string)
  }

  /** A weak graphics card gets a smaller picture of the shadows. */
  get shadowSize(): number {
    return this.key.shadow.mapSize.x
  }

  setShadowSize(size: number) {
    const { shadow } = this.key
    if (shadow.mapSize.x === size) return
    shadow.mapSize.set(size, size)
    shadow.map?.dispose()
    shadow.map = null
    this.onMove()
  }

  attach(scene: Scene) {
    this.scene = scene
    this.apply()
  }

  /** @param isOn the room has the light of the lamp. Otherwise it has the light of the night. */
  setOn(isOn: boolean) {
    const wanted = isOn ? 'lamp' : 'moon'
    if (this.wanted === wanted && this.light.target === 1) return
    this.wanted = wanted
    if (this.mode === wanted) {
      this.light.configure(isOn ? WARM_UP : DAWN)
      this.light.aim(1)
    } else {
      this.light.configure(SNAP)
      this.light.aim(0)
    }
    this.motor.start(this.step)
  }

  /** The cord goes down, and the lamp swings. */
  pullCord() {
    playSound('cord')
    this.pull.push(tokens['motion.cord'] * CORD_SPEED)
    if (!prefersReducedMotion()) this.swing.push(MathUtils.degToRad(tokens['motion.lamp-angle']) * ((2 * Math.PI) / SWING_SECONDS))
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const isSwinging = this.swing.step(seconds)
    const isPulled = this.pull.step(seconds)
    let isChanging = this.light.step(seconds)
    if (this.mode !== this.wanted && this.light.value < 0.03) {
      // In the dark moment, the light of the lamp becomes the light of the night, or the other way round.
      this.mode = this.wanted
      this.light.configure(this.mode === 'lamp' ? WARM_UP : DAWN)
      this.light.aim(1)
      this.point()
      for (const listener of this.listeners) listener()
      isChanging = true
    }
    this.apply()
    this.onMove()
    return isSwinging || isPulled || isChanging
  }

  /**
   * A small fire in the dark room, or `null`. It uses the light of the bulb, which is free while the lamp is off.
   *
   * @param dark from 0 for the usual moonlight to 1 for a room without it
   */
  setFire(fire: Fire | null) {
    this.fire = fire
    this.apply()
    this.motor.redraw()
  }

  /** The dark moment is now, so the next switch needs no way to it. */
  goDark() {
    this.light.jump(0)
    this.apply()
  }

  /** Points the light at the furniture. */
  private point() {
    const { position, target, angle, near, far } = this.beams[this.mode]
    this.key.position.copy(position)
    this.key.target.position.copy(target)
    this.key.target.updateMatrixWorld()
    this.key.angle = angle
    this.key.color.set(tokens[this.mode === 'lamp' ? 'color.light' : 'color.moon'])
    this.key.shadow.camera.near = near
    this.key.shadow.camera.far = far
    this.key.shadow.camera.updateProjectionMatrix()
  }

  /** Calls the listener in the dark moment between the two lights. */
  readonly listen = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** The room has the light of the night now, also when the lamp is about to turn on. */
  get isNight(): boolean {
    return this.mode === 'moon'
  }

  private apply() {
    const brightness = Math.max(0, this.light.value)
    const isLamp = this.mode === 'lamp'
    this.materials.ink.uInkTone.value = INK_TONE[this.mode]
    const lamp = isLamp ? brightness : 0
    const beam = this.beams[this.mode]
    const dark = this.fire?.dark ?? 0
    // The blue of the night is not in the light of a fire.
    this.materials.night.uNight.value = isLamp ? 0 : Math.min(1, brightness) * (1 - dark)
    this.key.intensity = beam.power * brightness * (1 - dark)
    const share = this.swing.value / MathUtils.degToRad(tokens['motion.lamp-angle'])
    this.key.position.x = beam.position.x + (isLamp ? share * tokens['light.sway'] * SWAY : 0)
    this.glow.intensity = tokens['light.glow'] * lamp * GLOW
    this.glow.position.x = this.body.position.x + Math.sin(this.swing.value) * this.drop
    this.glow.position.y = this.body.position.y - this.drop - SHADE.height - 6
    this.glow.position.z = LAMP_Z + 8
    if (this.fire && !isLamp) {
      this.glow.intensity = this.fire.level * FIRE
      this.glow.position.set(this.fire.x, this.fire.y, this.fire.z)
    }
    this.body.rotation.z = this.swing.value
    // The cord is light, so it stays behind the shade.
    this.string.rotation.z = -this.swing.value * 0.4 - this.swing.velocity * 0.12
    this.string.position.y = -this.drop - SHADE.height * 0.72 - this.pull.value
    const { enamelInside, enamelRim, bulb, halo } = this.materials
    enamelInside.emissiveIntensity = lamp * tokens['light.shade-inside']
    enamelRim.emissiveIntensity = lamp * tokens['light.shade-rim']
    bulb.emissiveIntensity = lamp * tokens['light.bulb']
    const strength = halo.uniforms['uStrength']
    if (strength) strength.value = lamp * tokens['light.halo']
    if (!this.scene) return
    const { environment } = this.materials
    this.scene.environment = isLamp ? environment.day : environment.night
    // A part of the light of the room stays in the dark moment.
    this.scene.environmentIntensity = tokens[isLamp ? 'light.environment' : 'light.night'] * (0.4 + 0.6 * brightness) * (1 - dark * 0.94)
  }

  /** The middle of the bulb, for the tests. */
  get isLampOn(): boolean {
    return this.wanted === 'lamp'
  }

  dispose() {
    this.motor.stop(this.step)
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
    this.key.shadow.map?.dispose()
    this.key.dispose()
    this.glow.dispose()
  }
}

/** The lamp gives light only when there is something to see. To turn it on is also the way to load the library again. */
const isLit = ({ settings, isReady, view }: RoomState) => settings.isLampOn && isReady && !view.failure

export const lamp = defineObject({
  create: (parts) => new LampObject(parts),
  update: (body, state) => {
    body.setOn(isLit(state))
  },
  describe: (body, state) => [
    {
      role: 'switch',
      name: 'lamp',
      label: 'Lamp. To turn it on also loads the library again.',
      isOn: isLit(state),
      hotspot: () => body?.hotspot ?? null,
      use: () => {
        const { settingsModel, model, announce } = state
        const isOn = !isLit(state)
        body?.pullCord()
        settingsModel.setLampOn(isOn)
        announce(isOn ? 'The lamp is on.' : 'The lamp is off.')
        if (isOn) model.reload()
      },
    },
  ],
})

/** Two twisted strands with fabric. */
function braid(length: number) {
  const strand = (phase: number) => {
    const turns = length / 9
    const steps = Math.ceil(turns * 8)
    const path = Array.from({ length: steps + 1 }, (_, index) => {
      const share = index / steps
      const angle = share * turns * Math.PI * 2 + phase
      return new Vector3(Math.cos(angle) * 0.85, 12 - share * length, Math.sin(angle) * 0.85)
    })
    return new TubeGeometry(new CatmullRomCurve3(path), steps, 1.05, 7)
  }
  const strands = [strand(0), strand(Math.PI)]
  const merged = mergeGeometries(strands)
  for (const each of strands) each.dispose()
  return merged
}

interface Beam {
  position: Vector3
  target: Vector3
  angle: number
  near: number
  far: number
  power: number
}

/**
 * The light comes from a point in front of the furniture, because a light between the bookcase and the wall can't reach
 * the spines. The cone is a little wider than the furniture, so the corners of the room are darker.
 */
function aim(room: Room, kind: 'lamp' | 'moon'): Beam {
  const isLamp = kind === 'lamp'
  const reach = room.width
  const position = isLamp
    ? new Vector3(room.lamp.x - 60, room.floor + room.height * tokens['light.lamp-height'], reach * tokens['light.lamp-distance'])
    : new Vector3(-room.width * 0.34, room.height * 1.05, reach * 0.72)
  const target = new Vector3(room.width * 0.5, room.height * 0.42, -60)
  const forward = target.clone().sub(position).normalize()
  const corners = [0, room.width].flatMap((x) => [0, room.height].flatMap((y) => [-270, 20].map((z) => new Vector3(x, y, z).sub(position))))
  const depths = corners.map((corner) => corner.dot(forward))
  const distance = target.distanceTo(position)
  return {
    position,
    target,
    angle: Math.min(1.25, Math.max(...corners.map((corner) => corner.angleTo(forward))) * 1.2),
    near: Math.max(40, Math.min(...depths) * 0.4),
    far: Math.max(...depths) * 1.25,
    power: tokens[isLamp ? 'light.lamp' : 'light.moon'] * distance * distance,
  }
}
