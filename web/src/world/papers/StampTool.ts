import { Group, Mesh, PlaneGeometry, type ShaderMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import type { HasNewLetter } from '../hasNewLetter.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import { createShadeMaterial } from '../materials/softMaterials.ts'
import { SOLID } from '../solidMarks.ts'
import { Spring } from '../springs.ts'
import { INK_AT, PAD_MM, PAD_PARTS, STAMP_AT_REST } from './padPlace.ts'
import { placeOnScreen, type PaperStage } from './Papers.ts'
import { RatingWheel } from './RatingWheel.ts'
import { buildStamp } from './stampForm.ts'
import { STAMP } from './wheelShape.ts'
import { PAGE_Z } from '../depths.ts'

export { PAD } from './padPlace.ts'

/** `rating` has a round foot for one number, and `format` has a long one for a word. */
export type StampFoot = 'rating' | 'format'

interface Pose {
  x: number
  y: number
  /** The distance from the paper in millimeters of the book. */
  height: number
  /** From 0 for a stamp that stands on its rubber to 1 for one that lies on its side. */
  tilt: number
  /** The surface with the stamp and its pad turns by this angle on its way, clockwise in radians. */
  angle: number
}

/** A half of the size of the round foot and of the long one. */
const RATING_FOOT = { width: STAMP.radius, height: STAMP.radius }
const WORD_FOOT = { width: 17, height: 6 }
/** In millimeters of the book: how far the shadow goes beside the foot, how it changes with the height, and its place over the paper. */
const SHADE = { beside: 4.5, wider: 0.5, aside: 0.35, over: 0.15, fades: 14, strength: 0.75 }
/** The hand waits a moment on the paper, lifts the stamp, and takes it away. In parts of the time of the fall. */
const HOLD = 0.32
const LEAVE = 1.5
/** A stamp that lies shows its side, and its handle points up on the window. */
const LYING = -Math.PI / 2
/** A hand never holds a stamp exactly upright on its way. */
const HELD = 0.12
/** The way over the pad, in parts of `motion.ink`: the stamp is over the felt, then it presses into it, and then it leaves it. The height is in millimeters. */
const INKING = { over: 0.5, down: 0.68, up: 0.8, height: 13 }
/** The hand lays the stamp down in this last part of its way back. */
const LAYS = 0.45
/** In faces for one second. The wheel comes to about a sixth of a turn between two faces. */
const REFUSAL_SPEED = 7

/** One rubber stamp. It has its place on the window, like the papers. The hand has only one stamp at a time, see `createBoth`. */
export class StampTool {
  readonly group = new Group()
  /** The stamp itself leans. Its shadow lies flat on the paper. */
  private readonly tool = new Group()
  private readonly shade: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly foot: StampFoot
  /** The hand takes this stamp only when the other one is at its place. */
  private other: StampTool | null = null
  /** The brass wheel for the quarters of a rating. It counts in faces, and it can go round and round. The stamp with a word has none. */
  private readonly wheel: RatingWheel | null
  private readonly turning = new Spring(0, 0.002, tokens['motion.wheel'])
  private readonly stage: PaperStage
  /** The middle of the pad, with the stamp beside it, or `null` when the stamp comes from outside of the window. */
  private rest: { x: number; y: number } | null = null
  private unit = 1
  /** The depth of the paper under the stamp. */
  private ground = PAGE_Z
  private from: Pose = { x: 0, y: 0, height: 0, tilt: 1, angle: 0 }
  private target: { x: number; y: number } | null = null
  private now: Pose = { x: 0, y: 0, height: 0, tilt: 1, angle: 0 }
  /** The time since the hand has the stamp over the paper. It is below 0 while the stamp takes its ink. */
  private time = 0
  /** The height at the start of the way back. It isn't 0 when the stamp didn't reach the paper. */
  private liftFrom = 0

  /** The stamp is on its way to the paper, and nothing is printed yet. */
  private isFalling = false

  private onBusy: (isBusy: boolean) => void = () => undefined
  private onPrint: () => void = () => undefined

  constructor(stage: PaperStage, foot: StampFoot) {
    this.stage = stage
    this.foot = foot
    this.wheel = foot === 'rating' ? new RatingWheel(stage.materials) : null
    const { materials } = stage
    const { wood, rubber, brass } = buildStamp(foot)
    this.tool.add(new Mesh(wood, materials.toolWood), new Mesh(rubber, foot === 'rating' ? materials.padInk : materials.rubber), new Mesh(brass, materials.toolBrass))
    if (this.wheel) this.tool.add(this.wheel.group)
    // The light of the lamp is almost level here. A real shadow falls far beside the stamp and looks like another thing.
    this.tool.traverse((object) => {
      object.castShadow = false
      object.receiveShadow = true
      object.userData[SOLID] = true
    })
    this.shade = new Mesh(new PlaneGeometry(1, 1), createShadeMaterial(tokens['color.shadow'], 0, true))
    this.group.add(this.tool, this.shade)
    this.group.visible = false
  }

  /** The stamp with the number and the one with a word. */
  static createBoth(stage: PaperStage): Record<StampFoot, StampTool> {
    const [rating, format] = [new StampTool(stage, 'rating'), new StampTool(stage, 'format')]
    rating.other = format
    format.other = rating
    return { rating, format }
  }

  /** The hand has the stamp, or it takes it soon. */
  get isBusy(): boolean {
    return this.target !== null
  }

  /** The time until the stamp is at its place again, in milliseconds. */
  private get remaining(): number {
    return this.target ? tokens['motion.stamp'] * (1 + HOLD + LEAVE) - this.time : 0
  }

  /**
   * @param onBusy tells when the stamp passes over the text of the page, and when it is gone
   * @param onPrint the foot is on the paper. The ink must be in the picture of the page when it returns: a slow computer can lift the stamp in the
   *   next frame.
   */
  listen(onBusy: (isBusy: boolean) => void, onPrint: () => void) {
    this.onBusy = onBusy
    this.onPrint = onPrint
  }

  /** Does the slow work for the first line of the reader. */
  prepare() {
    this.wheel?.print()
  }

  lettersChanged(hasNew: HasNewLetter) {
    this.wheel?.lettersChanged(hasNew)
  }

  /** The stamp lies beside its pad while the reader writes a line. @param rest the middle of their place, or `null` without a pad */
  waitAt(rest: { x: number; y: number } | null, unit: number) {
    this.rest = rest
    this.unit = unit
    if (!rest) this.ground = PAGE_Z
    if (this.target) return
    if (rest) {
      this.wheel?.print()
      this.show(this.away())
    } else this.group.visible = false
    this.stage.onChange()
  }

  /** The stamp and its pad lie on one surface, so they move and turn together. @param angle clockwise, around the middle of the pad */
  follow(offsetX: number, offsetY: number, z: number, angle: number) {
    this.ground = z
    if (this.target || !this.rest) return
    const lying = this.away()
    const [dx, dy] = [lying.x - this.rest.x, lying.y - this.rest.y]
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    this.show({ ...lying, x: this.rest.x + dx * cos - dy * sin + offsetX, y: this.rest.y + dx * sin + dy * cos + offsetY, angle })
  }

  /**
   * Presses the stamp on a point of the window.
   *
   * @returns `true` when the stamp falls, and `onPrint` of `listen` follows. `false` without motion: the ink is there at once.
   */
  press(x: number, y: number, unit: number): boolean {
    this.unit = unit
    if (prefersReducedMotion()) {
      playSound('stamp')
      return false
    }
    // A second press starts where the hand is now.
    this.from = this.target && this.group.visible ? { ...this.now } : this.away()
    this.target = { x, y }
    this.time = -(this.rest ? tokens['motion.ink'] : 0) - (this.other?.remaining ?? 0)
    this.liftFrom = 0
    this.isFalling = true
    this.group.visible = true
    playSound('stamp', { delay: (tokens['motion.stamp'] - this.time) / 1000 })
    this.onBusy(true)
    this.stage.motor.start(this.step)
    return true
  }

  /**
   * Turns the brass wheel by some faces, until it has the face `face`. A wheel that nobody sees has it at once.
   *
   * @param face from 0 for .00 to 3 for .75. The book before this one can have left the wheel on another face.
   */
  turnWheel(face: number, steps: number) {
    const target = this.turning.target + steps
    const missing = (((face - target) % 4) + 4) % 4
    const next = target + (missing > 2 ? missing - 4 : missing)
    if (next === this.turning.target) return
    if (!this.group.visible) {
      this.turning.jump(next)
      this.wheel?.turnTo(next)
      return
    }
    playSound('ratchet')
    this.turning.aim(next)
    this.stage.motor.start(this.stepWheel)
  }

  /** The wheel moves a little and springs back: its number has no other face. */
  refuseTurn(steps: number) {
    playSound('ratchet')
    this.turning.push(steps * REFUSAL_SPEED)
    this.stage.motor.start(this.stepWheel)
  }

  /** For the tests: the face that the wheel shows to the reader, or a number between two faces. */
  get face(): number {
    return ((this.turning.value % 4) + 4) % 4
  }

  private readonly stepWheel = (seconds: number): boolean => {
    const isTurning = this.turning.step(seconds)
    this.wheel?.turnTo(this.turning.value)
    this.stage.onChange()
    return isTurning
  }

  /** The book goes away, so the hand takes the stamp off the page. */
  withdraw() {
    if (!this.target) return
    if (this.time < (this.rest ? -tokens['motion.ink'] : 0)) {
      // The hand didn't take this stamp yet.
      this.end()
      return
    }
    const share = this.time / tokens['motion.stamp']
    if (share >= 1 + HOLD) return
    this.target = { x: this.now.x, y: this.now.y }
    this.liftFrom = this.now.height
    this.time = tokens['motion.stamp'] * (1 + HOLD)
  }

  /** The place before and after a press. */
  private away(): Pose {
    return this.rest ? { ...this.onPlace(STAMP_AT_REST), height: 0, tilt: 1, angle: 0 } : { x: window.innerWidth * 0.62, y: window.innerHeight + 120, height: 60, tilt: 0.4, angle: 0 }
  }

  /** A place beside the middle of the pad, on the window. */
  private onPlace({ x, y }: { x: number; y: number }): { x: number; y: number } {
    const { x: middle, y: height } = this.rest ?? { x: 0, y: 0 }
    return { x: middle + x * this.unit, y: height - y * this.unit }
  }

  /** The hand takes the stamp from its side, presses it into the felt, and lifts it again. @param share from 0 to 1 */
  private takeInk(share: number) {
    const { from } = this
    const pad = this.onPlace(INK_AT)
    const { over, down, up, height: high } = INKING
    if (share < over) {
      const across = ease(share / over)
      // It is above the wall of the tin before it is over it.
      const lift = ease(Math.min(1, share / (over * 0.6)))
      this.show({ x: mix(from.x, pad.x, across), y: mix(from.y, pad.y, across), height: mix(from.height, high, lift), tilt: mix(from.tilt, 0, across), angle: mix(from.angle, 0, across) })
      return
    }
    const deep = share < down ? ((share - over) / (down - over)) ** 2 : share < up ? 1 : 1 - ease((share - up) / (1 - up))
    this.show({ ...pad, height: mix(high, PAD_MM, deep), tilt: 0, angle: 0 })
  }

  private readonly step = (seconds: number): boolean => {
    const { target } = this
    if (!target) return false
    const isInking = this.time < 0
    this.time += seconds * 1000
    if (this.time < 0) {
      if (this.rest) this.takeInk(Math.max(0, 1 + this.time / tokens['motion.ink']))
      else this.show(this.from)
      this.stage.onChange()
      return true
    }
    if (isInking && this.rest) this.from = { ...this.onPlace(INK_AT), height: INKING.height, tilt: 0, angle: 0 }
    const { from } = this
    const fall = tokens['motion.stamp']
    const share = this.time / fall
    if (this.isFalling && share >= 1) {
      this.isFalling = false
      // The reader sees the stamp on the paper before the hand lifts it from its print.
      this.stage.motor.endFrame()
      this.onPrint()
    }
    if (share < 1) {
      // The hand brings the stamp over the place, and then it falls with all its weight.
      const across = ease(Math.min(1, share / 0.72))
      const down = Math.max(0, (share - 0.6) / 0.4) ** 2
      const height = from.height + (24 - from.height) * across
      this.show({ x: mix(from.x, target.x, across), y: mix(from.y, target.y, across), height: height * (1 - down), tilt: mix(from.tilt, HELD, across) * (1 - down), angle: mix(from.angle, 0, across) })
    } else if (share < 1 + HOLD) {
      this.show({ ...target, height: 0, tilt: 0, angle: 0 })
    } else {
      const end = this.away()
      const part = Math.min(1, (share - 1 - HOLD) / LEAVE)
      const across = ease(part)
      const arc = Math.sin(Math.PI * Math.min(1, part * 1.1)) * 16
      this.show({ x: mix(target.x, end.x, across), y: mix(target.y, end.y, across), height: mix(this.liftFrom, end.height, across) + Math.max(0, arc), tilt: mix(0, end.tilt, ease(Math.max(0, (part - 1 + LAYS) / LAYS))), angle: 0 })
      if (part === 1) {
        this.end()
        return false
      }
    }
    this.stage.onChange()
    return true
  }

  private end() {
    this.target = null
    this.isFalling = false
    this.group.visible = this.rest !== null
    this.stage.onChange()
    this.onBusy(false)
  }

  private show(pose: Pose) {
    this.group.visible = true
    this.now = pose
    this.place()
  }

  readonly place = () => {
    if (!this.group.visible) return
    const { x, y, height, tilt, angle } = this.now
    // The height is in millimeters of the book, and the first call tells their size in the room.
    placeOnScreen(this.group, this.stage, x, y, this.ground, this.unit)
    const [lean, turn] = [tilt * LYING, tilt * STAMP_AT_REST.turn - angle]
    // A tilted stamp stands on the edge of its foot, and at the end it lies on the side of its mount.
    const edge = this.size.height * Math.sin(-lean)
    placeOnScreen(this.group, this.stage, x, y, this.ground + (height + edge) * this.group.scale.x, this.unit)
    this.tool.rotation.set(lean, 0, turn, 'ZXY')
    this.placeShade(height, edge, STAMP.end * Math.sin(-lean), turn)
  }

  private get size() {
    return this.foot === 'rating' ? RATING_FOOT : WORD_FOOT
  }

  /** @param long how far the stamp reaches over the paper, from its foot along its handle. The soft shadow is below the foot: on the felt while the stamp is over its pad, and otherwise on the paper. Higher up, it is wider and paler. */
  private placeShade(height: number, edge: number, long: number, turn: number) {
    const { now, unit, shade } = this
    const pad = this.onPlace(PAD_PARTS.tin)
    const isOverPad = this.rest !== null && Math.abs(now.x - pad.x) < (PAD_PARTS.size.width / 2) * unit && Math.abs(now.y - pad.y) < (PAD_PARTS.size.height / 2) * unit
    const above = Math.max(0, height - (isOverPad ? PAD_MM : 0))
    const { width, height: tall } = this.size
    const soft = SHADE.beside + above * SHADE.wider
    shade.scale.set(2 * (width + soft), 2 * (tall + soft) + long, 1)
    shade.rotation.z = turn
    const aside = -SHADE.aside * (1 + above)
    shade.position.set(aside - (Math.sin(turn) * long) / 2, aside + (Math.cos(turn) * long) / 2, -above - edge + SHADE.over)
    const strength = shade.material.uniforms['uStrength']
    if (strength) strength.value = SHADE.strength / (1 + above / SHADE.fades)
  }

  dispose() {
    this.stage.motor.stop(this.step)
    this.stage.motor.stop(this.stepWheel)
    this.wheel?.dispose()
    this.shade.material.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

const mix = (from: number, to: number, share: number) => from + (to - from) * share
const ease = (share: number) => share * share * (3 - 2 * share)
