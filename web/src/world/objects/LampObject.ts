import {
  Box3,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  Group,
  LatheGeometry,
  MathUtils,
  Matrix4,
  Mesh,
  PlaneGeometry,
  SphereGeometry,
  SpotLight,
  TubeGeometry,
  Vector2,
  Vector3,
  type BufferAttribute,
  type BufferGeometry,
  type IUniform,
  type Material,
  type Scene,
} from 'three'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import type { Materials } from '../materials/materials.ts'
import { LIGHT_COMES_MM } from '../depths.ts'
import type { LampLight } from '../rooms/RoomDescription.ts'
import { LAMP, type Room } from '../room.ts'
import { uniformsOf } from '../picture/reach.ts'
import { Spring, type Motor } from '../springs.ts'
import { beamPlace, lampBeam, MOON_WIDE, moonBeam, type BeamLight } from './beams.ts'
import { Filament } from './filament.ts'
import { joinGeometries } from './joinGeometries.ts'
import { addScrew, at } from './parts.ts'
import { HALO } from '../materials/softMaterials.ts'
import { defineObject, type Body, type BodyParts, type Hotspot, type RoomState } from './RoomObject.ts'
import { tube } from './shapes.ts'
import { SolidBuilder, type SolidPart } from './SolidBuilder.ts'
import { turned } from './turned.ts'


const SHADE = { radius: 60, height: 42 }
const LAMP_Z = LAMP.z

/** The outlines of a shade as points of [radius, height]. All shades have the same rim, because the light comes out of it. */
export interface ShadeForm {
  /** From the fitting down. */
  outside: readonly (readonly [number, number])[]
  /** From the rim up. */
  inside: readonly (readonly [number, number])[]
}

const CONE_SHADE: ShadeForm = {
  outside: [[12, 0], [15.6, -1.6], [19, -5.4], [25, -9.4], [34, -14], [43.6, -20.6], [51.4, -28.6], [56.6, -36.4]],
  inside: [[55, -37.4], [49.8, -29.8], [42.2, -22], [33, -15.6], [24, -11], [10, -8]],
}

const CORD_MM = 34
/** The brass knob at the lower end of the chain, from below. A cap with a bead holds the last ball. */
const KNOB = [[0, -11.2], [0.9, -11.1], [1.8, -10.75], [2.7, -10.05], [3.4, -9.1], [3.95, -7.9], [4.15, -6.6], [3.95, -5.3], [3.35, -4.1], [2.5, -3.2], [1.75, -2.55], [1.5, -2.1], [1.75, -1.65], [2.1, -1.2], [2.1, -0.7], [1.75, -0.2], [1.3, 0.25], [0.8, 0.6], [0, 0.75]] as const
/** The lamp hangs free: it needs about three swings to come to rest, and a swing loses little of its motion. */
const SWING_SECONDS = tokens['motion.lamp'] / 3300
const SWING_DAMPING = 0.2
/** The chain: the balls hang on a wire, and the space between two of them is smaller than a ball. */
const CHAIN = { step: 2.7, ball: 1.12, wire: 0.42 }
/**
 * The brass barrel of the switch in the shade, beside the socket. The chain comes out of its mouth and goes on inside of it, so a pull brings more of the
 * chain out. The place is from the axis and from the fitting.
 */
const SWITCH = { x: 25.2, z: 8, mouth: -30.2, radius: 3.6, high: 13.5, hidden: 11.5 }
/**
 * A mesh that also draws the shadows of its neighbors, so the shadow of the complete lamp is one drawing.
 *
 * @param still neighbors that never move on their own
 * @param chain a neighbor that does. `place` puts its shadow where the chain is.
 */
function withShadowOf(own: BufferGeometry, still: readonly BufferGeometry[], chain: BufferGeometry, material: Material) {
  const mesh = new Mesh(joinGeometries([own, ...still, chain]), material)
  const { geometry } = mesh
  const count = (own.getIndex() ?? own.getAttribute('position')).count
  geometry.setDrawRange(0, count)
  // The neighbors are here only for their shadows. The collision check finds them in their own meshes, at their own places.
  geometry.userData['parts'] = (own.userData['parts'] as SolidPart[] | undefined) ?? [{ start: 0, end: own.getAttribute('position').count }]
  mesh.castShadow = true
  mesh.onBeforeShadow = () => { geometry.setDrawRange(0, Infinity) }
  mesh.onAfterShadow = () => { geometry.setDrawRange(0, count) }
  const [points, from] = [geometry.getAttribute('position') as BufferAttribute, chain.getAttribute('position')]
  const first = points.count - from.count
  const point = new Vector3()
  const last = new Matrix4().makeScale(0, 0, 0)
  const place = (matrix: Matrix4) => {
    if (matrix.equals(last)) return
    last.copy(matrix)
    for (let index = 0; index < from.count; index++) {
      point.fromBufferAttribute(from, index).applyMatrix4(matrix)
      points.setXYZ(first + index, point.x, point.y, point.z)
    }
    points.clearUpdateRanges()
    points.addUpdateRange(first * 3, from.count * 3)
    points.needsUpdate = true
  }
  return { mesh, place }
}

/** The pointer touches the chain, and it sways by this speed. */
const TOUCH_SPEED = 1.1
/** The start speed that pulls the cord as far as the token. */
const CORD_SPEED = 26
/** How far the light goes when the lamp is at its largest angle, in parts of `light.sway`. */
const SWAY = 2.4
const GLOW = 60_000
/** The bulb is in the shade, so its light goes down in a wide cone. The angle is from the bulb to the rim. */
const BULB = { y: -29, radius: 11 }
/** A frosted bulb with its neck in the socket, from below. The heights are from the fitting. */
const BULB_FORM = [[0, -40.4], [4.4, -39.6], [8.6, -36.2], [10.8, -31], [10.7, -26.6], [9, -22.4], [6.4, -18.6], [5, -15.6], [4.8, -12]] as const
/** The cord ends in the grip of the fitting, this far above the lower end of its hole. */
const GRIP = { top: 31.6, hole: 28 }
const CONE = Math.atan2(SHADE.radius, SHADE.height + BULB.y)
/** A page without a shadow is brighter than this, as a color of the screen from 0 to 1. */
const INK_TONE = { lamp: 0.7, moon: 0.45 }
/** The switch is at the lower end of the way of the cord. */
const CLICK_SECONDS = 0.07
/** The eye gets used to the night in this time. In the light of the lamp, it follows the light at once. */
const EYE_SECONDS = tokens['motion.light'] / 2000
/** The part of the light around the furniture that the eye sees beside the light of the lamp. */
const NIGHT_BESIDE_LAMP = 0.4
/** The opening of the shade looks at the dark floor, so at night its white side gets only this part of the light of the room. */
const INSIDE_AT_NIGHT = 0.3
/** The light on the fronts of the furniture doesn't reach the opening. The enamel has the light of the bulb, see `glowInside`. */
const INSIDE_BY_DAY = 0.4
/** With less light of the lamp than this, the papers have the inks of the night. */
const NIGHT_INKS = 0.25

/** Where the light of the lamp on the fronts comes from. */
export const lightPlace = (room: Room, light: LampLight) => beamPlace(room, light, room.lamp.rim)

/** The distance from the bulb to the nearest enamel. */
const NEAREST = 23
/** The gloss of the bulb on the enamel behind it, as a part of its light on the nearest enamel. */
const GLOSS = 1
/** The reader looks up to the lamp a little. */
const TO_READER = new Vector3(0, -0.35, 1).normalize()
/** The even light on the enamel. The light of the bulb comes on it, see `glowInside`. */
const EVEN_LIGHT = 0.1

const ENAMEL = new Color(tokens['color.paper.light'])

/**
 * The pendant lamp and the light of the room. The room has two lights. The pale light of the night comes from the left and
 * is always there. The lamp adds its warm light from the upper right:
 *
 * - The bulb throws a cone below the shade. The cone hangs on the lamp, so it swings with it.
 * - A second light brings it to the fronts of the furniture, see `lampBeam`.
 *
 * Only the lights that are visible draw their shadows again.
 */
export class LampObject implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  private readonly body = new Group()
  private readonly string = new Group()
  private readonly key: BeamLight
  private readonly moon: BeamLight
  private readonly cone: SpotLight
  private readonly swing = new Spring(0, 0.0012, { duration: SWING_SECONDS, bounce: 1 - SWING_DAMPING })
  private readonly pull = new Spring(0, 0.1, tokens['motion.swing'])
  /** Puts the shadow of the chain where the chain is. */
  private placeShadow: (matrix: Matrix4) => void = () => undefined
  private readonly sway = new Spring(0, 0.002, tokens['motion.ribbon'])
  private readonly filament = new Filament(tokens['motion.light'] / 700)
  /** From 0 in the light of the lamp to 1 when the eye is used to the night. */
  private eye = 1
  /** The time until the cord moves the switch. */
  private untilClick = 0
  private isHeld = false
  private lightEvery = 1
  private lightFrames = 0
  private isOn = false
  private hasNightInks = true
  private readonly warm = new Color()
  private readonly around = new Color()
  private readonly materials: Materials
  private readonly motor: Motor
  private readonly drop: number
  /** The color of the hot wire. */
  private readonly lit: Color
  private readonly look: LampLight
  private readonly nightLight: number
  onMove: () => void = () => undefined
  private readonly listeners = new Set<() => void>()

  /** @param form the outline of the shade, from its fitting to its rim */
  constructor({ materials, room, look, motor, lampBefore }: BodyParts, form: ShadeForm = CONE_SHADE) {
    this.materials = materials
    this.motor = motor
    this.lit = new Color(look.light.color)
    this.look = look.light
    this.nightLight = look.nightLight
    if (lampBefore) {
      const { isOn, eye, heat } = lampBefore.light
      this.isOn = isOn
      this.eye = eye
      Object.assign(this.filament, { isOn, heat })
    }
    const top = room.lamp.top
    this.drop = top - room.lamp.rim - SHADE.height
    this.key = lampBeam(room, look.light, room.lamp.rim)
    this.moon = moonBeam(room, tokens)
    for (const each of [this.key, this.moon]) this.group.add(each, each.target)
    this.cone = new SpotLight(look.light.color, 0, room.height * 1.6, CONE, 0.3, 2)
    this.cone.position.set(0, -this.drop + BULB.y, 0)
    this.cone.target.position.set(0, -this.drop - room.height, 0)
    this.body.add(this.cone, this.cone.target)
    this.group.add(this.body)

    this.build(room, form)
    const y = top - this.drop
    this.hotspot = {
      order: 2,
      box: new Box3(new Vector3(room.lamp.x - SHADE.radius - 4, y - SHADE.height - CORD_MM - 4, LAMP_Z - 10), new Vector3(room.lamp.x + SHADE.radius + 4, y + 30, LAMP_Z + 20)),
      onHover: this.answer,
    }
    this.apply()
  }

  private build(room: Room, { outside, inside }: ShadeForm) {
    const { materials, body, drop } = this
    const { radius, height } = SHADE
    body.position.set(room.lamp.x, room.lamp.top, LAMP_Z)
    const shape = (profile: readonly (readonly [number, number])[]) => turned([...profile].reverse()).translate(0, -drop, 0)
    body.add(
      // The white enamel is rolled around the rim, also on its inner side: a reader who looks up sees the far rim from there.
      new Mesh(
        shape([[radius - 0.4, -height + 0.6], [radius + 1.5, -height - 0.3], [radius + 2.2, -height - 1.5], [radius + 1.5, -height - 2.7], [radius + 0.2, -height - 3.1], [radius - 1.1, -height - 2.8], [radius - 1.7, -height - 1.8], [radius - 1.4, -height - 0.8], [radius - 0.8, -height - 0.2]]),
        materials.enamelRim,
      ),
      new Mesh(shape([[radius - 0.4, -height - 2.4], ...inside]), materials.enamelInside),
      new Mesh(turned(BULB_FORM).translate(0, -drop, 0), materials.bulb),
      this.glowInside(shape([[radius - 1.2, -height - 2], ...inside.map(([x, y]) => [Math.max(0, x - 0.5), y - 0.5] as const)]), turned(BULB_FORM.map(([x, y]) => [x * 1.02, y - 0.1] as const)).translate(0, -drop, 0)),
    )
    const brass = new SolidBuilder()
    // The fitting: a ribbed cap, a gallery with three screws, and the socket.
    const form = [[13.4, -1.4], [14.8, 0], [14.8, 2.2], [13, 3], [12.4, 5], [9.4, 7.4], [8.6, 9], [9.4, 10], [9.4, 11.4], [8.6, 12.4], [9.4, 13.4], [9.4, 14.8], [8.4, 16], [6, 18.4], [4.6, 23], [4.8, 25], [3.6, 27], [3.3, 30.6], [2.9, GRIP.top], [2.2, GRIP.top], [2, GRIP.top - 0.8], [2, GRIP.hole], [0, GRIP.hole]] as const
    brass.add(
      turned(form),
      at(0, -drop, 0),
    )
    for (const angle of [-0.9, 0.1, 1.1]) {
      const x = Math.sin(angle) * 14.6
      addScrew(brass, x, -drop + 1.1, Math.cos(angle) * 14.6, 1.5, angle)
    }
    brass.add(turned([[4.6, -20], [6.4, -19], [6.4, -10], [8, -9]]), at(0, -drop, 0))
    const { x: aside, z: before, mouth, radius: wide, high } = SWITCH
    // From the mouth up: a lip that is round, so it doesn't saw at the chain, the barrel, and its cap. An arm holds it at the socket.
    brass.add(turned([[1.7, mouth + 2.4], [1.7, mouth + 0.6], [2.1, mouth], [2.8, mouth], [3.1, mouth + 0.6], [2.8, mouth + 1.4], [wide, mouth + 2.2], [wide, mouth + high - 1.4], [wide - 0.8, mouth + high - 0.4], [0, mouth + high]]), at(aside, -drop, before))
    const [outX, outZ] = [aside / Math.hypot(aside, before), before / Math.hypot(aside, before)]
    brass.add(tube([[outX * 5.6, -16.2, outZ * 5.6], [outX * 12, -16.6, outZ * 12], [aside - outX * 2.6, mouth + high * 0.62, before - outZ * 2.6]], 1.5), at(0, -drop, 0))
    body.add(new Mesh(brass.build(), materials.brass), new Mesh(braid(12, GRIP.hole + 0.4 - drop), materials.cord))

    const chain = new SolidBuilder()
    const count = Math.round(CORD_MM / CHAIN.step)
    for (let index = -Math.floor(SWITCH.hidden / CHAIN.step); index < count; index++) chain.add(new SphereGeometry(CHAIN.ball, 10, 8), at(0, -index * CHAIN.step, 0))
    chain.add(rod(CHAIN.wire, SWITCH.hidden, -CORD_MM), at(0, 0, 0), 0.8)
    chain.add(turned(KNOB), at(0, -CORD_MM, 0))
    const string = new Mesh(chain.build(), materials.hand)
    this.string.add(string)
    // A shadow is soft, so nobody sees the threads of the cord or the facets of a ball in it.
    const still = [new LatheGeometry(form.map(([x, y]) => new Vector2(x, y)), 20).translate(0, -drop, 0), rod(1.8, 12, GRIP.hole - drop)]
    const beads = Array.from({ length: count }, (_, index) => new SphereGeometry(CHAIN.ball, 6, 4).translate(0, -index * CHAIN.step, 0))
    const hanging = joinGeometries([rod(CHAIN.wire, 0, -CORD_MM), ...beads, turned(KNOB, 12).translate(0, -CORD_MM, 0)])
    const { mesh: shade, place } = withShadowOf(shape([...outside, [radius, -height]]), still, hanging, materials.enamel)
    this.placeShadow = place
    body.add(shade)
    this.string.position.set(SWITCH.x, -drop + SWITCH.mouth, SWITCH.z)
    body.add(this.string)
  }

  /** The halo of the lamp, the light of the bulb on the white enamel, bright above the bulb and weak at the rim, and the hot wire behind the frosted glass. */
  private glowInside(shade: BufferGeometry, glass: BufferGeometry): Mesh {
    const bulb = new Vector3(0, BULB.y - this.drop, 0)
    const [place, normal] = [new Vector3(), new Vector3()]
    const lay = (geometry: BufferGeometry, light: () => number) => {
      const [points, normals, uv] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.getAttribute('uv')]
      for (let index = 0; index < points.count; index++) {
        place.fromBufferAttribute(points, index)
        normal.fromBufferAttribute(normals, index)
        uv.setXY(index, 0.5, 0.49 - haloReach(light()) / 2)
      }
    }
    lay(shade, () => {
      const way = bulb.clone().sub(place)
      const distance = way.length()
      // The enamel is white, so a part of the light comes from the other side of the shade.
      const direct = (NEAREST / distance) ** 2 * (0.35 + 0.65 * Math.abs(way.dot(normal) / distance))
      // The reader sees the gloss of the bulb in the wall behind it, and less of it at the sides.
      const behind = Math.max(0, -place.z / Math.max(1, Math.hypot(place.x, place.z)))
      return Math.min(1, direct + GLOSS * (0.6 + 0.4 * behind ** 2) * (NEAREST / distance))
    })
    lay(glass, () => Math.max(0, normal.dot(TO_READER)) ** 3)
    // The halo around the lamp has the same material, so all of it is one drawing.
    const around = new PlaneGeometry(HALO.size, HALO.size).translate(0, 4 - this.drop - SHADE.height, 0)
    const parts = [shade, glass, around]
    const merged = joinGeometries(parts)
    for (const part of parts) part.dispose()
    const mesh = new Mesh(merged, this.materials.halo)
    mesh.renderOrder = 3
    return mesh
  }

  /** The lights on the fronts come to the reader with an open thing. @param share from 0 for a thing at its place to 1 for an open one */
  comeNear(share: number) {
    for (const each of [this.key, this.moon]) each.comeNear(share * LIGHT_COMES_MM)
  }

  /** A weak graphics card gets a smaller picture of the shadows. */
  get shadowSize(): number {
    return this.key.shadow.mapSize.x
  }

  setShadowSize(size: number) {
    if (this.key.shadow.mapSize.x === size) return
    this.key.setShadowSize(size)
    // The shadows of the night are softer.
    this.moon.setShadowSize(size / 2, MOON_WIDE)
    this.onMove()
  }

  /** See `Quality.lightEvery`. */
  setLightEvery(frames: number) {
    this.lightEvery = frames
  }

  /** The light also goes over the walls beside the room, up to the columns of other rooms. */
  reachTo(room: Room) {
    for (const each of [this.key, this.moon]) each.reachTo(room)
    this.onMove()
  }

  /** The light goes on as it was in the room that leaves. */
  follow({ light: { isOn, eye, heat } }: Pick<LampObject, 'light'>) {
    this.isOn = isOn
    this.eye = eye
    Object.assign(this.filament, { isOn, heat })
    this.apply()
  }

  attach(scene: Scene) {
    scene.environment = this.materials.environment.now
  }

  /** @param isOn the lamp gives light. Otherwise the room has only the light of the night. */
  setOn(isOn: boolean) {
    if (this.isOn === isOn) return
    this.isOn = isOn
    this.motor.start(this.step)
  }

  /**
   * The light stays as it is while the light table is out, because a change of the light costs a frame almost as much as the table does. A change that
   * comes in this time waits until the table is home.
   */
  hold(isHeld: boolean) {
    if (this.isHeld === isHeld) return
    this.isHeld = isHeld
    this.motor.start(this.step)
  }

  /** The light doesn't change, and no change waits. */
  get isSteady(): boolean {
    const { isOn, filament, eye, untilClick } = this
    return untilClick === 0 && filament.isOn === isOn && filament.heat === Number(isOn) && eye === Number(!isOn)
  }

  /** The pointer touches the chain. */
  private readonly answer = (isHovered: boolean) => {
    if (!isHovered || prefersReducedMotion()) return
    this.sway.push(TOUCH_SPEED)
    this.motor.start(this.step)
  }

  /** The cord goes down, and the lamp swings. The chain is at the right of the lamp, so a pull brings this side down first. */
  pullCord() {
    playSound('cord')
    if (!prefersReducedMotion()) this.untilClick = CLICK_SECONDS
    this.pull.push(tokens['motion.cord'] * CORD_SPEED)
    if (!prefersReducedMotion()) this.swing.push(-MathUtils.degToRad(tokens['motion.lamp-angle']) * ((2 * Math.PI) / SWING_SECONDS))
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const isSwinging = this.swing.step(seconds)
    const isPulled = this.pull.step(seconds)
    const isSwaying = this.sway.step(seconds)
    const isWaiting = this.untilClick > 0
    this.untilClick = Math.max(0, this.untilClick - seconds)
    const isChanging = !isWaiting && this.changeLight(seconds)
    this.lightFrames = isChanging ? this.lightFrames + 1 : 0
    this.apply()
    this.onMove()
    return isSwinging || isPulled || isSwaying || isWaiting || isChanging
  }

  private changeLight(seconds: number): boolean {
    if (this.isHeld) return false
    this.filament.isOn = this.isOn
    const night = Number(!this.isOn)
    if (prefersReducedMotion()) {
      this.filament.jump()
      this.eye = night
      return false
    }
    const isHeatChanging = this.filament.step(seconds)
    if (this.eye === night) return isHeatChanging
    if (this.isOn) this.eye = Math.min(this.eye, 1 - this.filament.light)
    else this.eye = 1 - (1 - this.eye) * Math.exp(-seconds / EYE_SECONDS)
    if (Math.abs(this.eye - night) < 0.004) this.eye = night
    return true
  }

  /** Calls the listener when the papers need other inks. */
  readonly listen = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** The room has so little light of the lamp that the papers need the inks of the night. */
  get isNight(): boolean {
    return this.hasNightInks
  }

  /** From 0 in the light of the lamp to 1 when the eye is used to the night. */
  get night(): number {
    return this.eye
  }

  private apply() {
    const { filament, eye, warm, swing, materials } = this
    const { light } = filament
    // A cooler wire is more orange. The eye sees its glow for a longer time than the light on the furniture.
    const glow = light ** 0.6
    warm.set(tokens['color.ember']).lerp(this.lit, glow)
    materials.eye(eye)
    materials.night.uNight.value = eye
    materials.doorLight.set(warm, light, eye)
    materials.lightPages(light)
    materials.ink.uInkTone.value = MathUtils.lerp(INK_TONE.moon, INK_TONE.lamp, light)

    this.key.intensity = this.key.full * light
    this.key.color.copy(warm)
    this.key.shift((swing.value / MathUtils.degToRad(tokens['motion.lamp-angle'])) * tokens['light.sway'] * SWAY)
    this.moon.intensity = this.moon.full * eye
    this.cone.intensity = tokens['light.glow'] * light * GLOW
    this.cone.color.copy(warm)

    this.body.rotation.z = swing.value
    // The cord is light, so it stays behind the shade.
    this.string.rotation.z = -swing.value * 0.4 - swing.velocity * 0.12 + this.sway.value
    // The chain hangs free up to the switch: it never goes up into it.
    this.string.position.y = -this.drop + SWITCH.mouth - Math.max(0, this.pull.value)
    this.string.updateMatrix()
    this.placeShadow(this.string.matrix)
    const { enamelInside, enamelRim, bulb, halo } = materials
    for (const each of [enamelInside, enamelRim, bulb]) each.emissive.copy(warm)
    enamelInside.color.copy(ENAMEL).multiplyScalar(MathUtils.lerp(INSIDE_AT_NIGHT, INSIDE_BY_DAY, light))
    bulb.color.copy(ENAMEL).multiplyScalar(MathUtils.lerp(INSIDE_AT_NIGHT, 1, light))
    enamelInside.emissiveIntensity = light * tokens['light.shade-inside'] * EVEN_LIGHT
    enamelRim.emissiveIntensity = light * tokens['light.shade-rim']
    bulb.emissiveIntensity = filament.ember * tokens['light.bulb']
    // The eye that is used to the night still sees the color of the hot wire.
    for (const each of [enamelInside, bulb]) Object.assign(uniformsOf(each)?.['uOwnLight'] ?? {}, { value: Math.min(1, filament.ember * 12) })
    const strength = halo.uniforms['uStrength']
    if (strength) strength.value = glow * tokens['light.halo']
    ;(halo.uniforms['uColor'] as IUniform<Color>).value.copy(warm)
    // The last frame of a change always has the right light.
    if (this.lightFrames % this.lightEvery === 0) materials.environment.mix(this.around.copy(warm).multiplyScalar(light * this.look.around), this.nightLight * MathUtils.lerp(NIGHT_BESIDE_LAMP, 1, eye), this.look.fromWalls)

    const hasNightInks = light < NIGHT_INKS
    if (this.hasNightInks === hasNightInks) return
    this.hasNightInks = hasNightInks
    for (const listener of this.listeners) listener()
  }

  /** The switch, the heat of the wire, and the state of the eye. */
  get light(): { isOn: boolean; eye: number; heat: number } {
    return { isOn: this.isOn, eye: this.eye, heat: this.filament.heat }
  }

  /** For the tests. */
  get swingAngle(): number {
    return this.swing.value
  }

  get isLampOn(): boolean {
    return this.isOn
  }

  dispose() {
    this.motor.stop(this.step)
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
    for (const each of [this.key, this.moon, this.cone]) each.dispose()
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
        const { settingsModel, reload, announce } = state
        const isOn = !isLit(state)
        body?.pullCord()
        settingsModel.setLampOn(isOn)
        announce(isOn ? 'The lamp is on.' : 'The lamp is off.')
        if (isOn) reload()
      },
    },
  ],
})

/** The place in the picture of `createHaloMaterial` with this part of its brightest light, as a part of its radius. */
export function haloReach(light: number): number {
  let [near, far] = [0, 1]
  for (let step = 0; step < 14; step++) {
    const middle = (near + far) / 2
    if ((Math.exp(-middle * middle * 7) * 0.55 + Math.exp(-middle * 3.4) * 0.22) / 0.77 > light) near = middle
    else far = middle
  }
  return near
}

function rod(radius: number, top: number, bottom: number) {
  return new CylinderGeometry(radius, radius, top - bottom, 6, 1, true).translate(0, (top + bottom) / 2, 0)
}

/** Two twisted strands with fabric. */
function braid(top: number, bottom: number) {
  const length = top - bottom
  const strand = (phase: number) => {
    const turns = length / 9
    const steps = Math.ceil(turns * 9)
    const path = Array.from({ length: steps + 1 }, (_, index) => {
      const share = index / steps
      const angle = share * turns * Math.PI * 2 + phase
      return new Vector3(Math.cos(angle) * 0.85, top - share * length, Math.sin(angle) * 0.85)
    })
    return new TubeGeometry(new CatmullRomCurve3(path), steps, 1.05, 6)
  }
  const strands = [strand(0), strand(Math.PI)]
  const merged = joinGeometries(strands)
  for (const each of strands) each.dispose()
  return merged
}
