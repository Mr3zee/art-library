import { BoxGeometry, CylinderGeometry, Group, LatheGeometry, Matrix4, Mesh, PlaneGeometry, type ShaderMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import { createShadeMaterial } from '../materials/softMaterials.ts'
import { points } from '../objects/parts.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { SOLID } from '../solids.ts'
import { Spring } from '../springs.ts'
import { placeOnScreen, type PaperStage } from './Papers.ts'
import { RatingWheel } from './RatingWheel.ts'
import { WHEEL } from './wheelShape.ts'

/** `rating` has a round foot for one number, and `format` has a long one for a word. */
export type StampFoot = 'rating' | 'format'

interface Pose {
  x: number
  y: number
  /** The distance from the paper in millimeters of the book. */
  height: number
  /** How far the handle leans to the hand of the reader, from 0 to 1. */
  tilt: number
}

/** The depth of the papers of the open book. */
export const PAGE_Z = 258
/** A half of the size of the round foot and of the long one. */
const RATING_FOOT = { width: 3.7, height: 3.7 }
const WORD_FOOT = { width: 17, height: 6 }
/** In millimeters of the book: how far the shadow goes beside the foot, how it changes with the height, and its place over the paper. */
const SHADE = { beside: 4.5, wider: 0.5, aside: 0.35, over: 0.15, fades: 14, strength: 0.75 }
/** The hand waits a moment on the paper, lifts the stamp, and takes it away. In parts of the time of the fall. */
const HOLD = 0.32
const LEAVE = 1.5
/** How far the stamp leans on its pad, and the angle around the X axis for a tilt of 1. */
const REST_TILT = 0.62
const TILT_X = WHEEL.lean / REST_TILT
/** In faces for one second. The wheel comes to about a sixth of a turn between two faces. */
const REFUSAL_SPEED = 7

/** The rubber stamp. It has its place on the window, like the papers. */
export class StampTool {
  readonly group = new Group()
  /** The stamp itself leans. Its shadow lies flat on the paper. */
  private readonly tool = new Group()
  private readonly shade: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly feet: Record<StampFoot, Group>
  /** The brass wheel for the quarters of a rating. It counts in faces, and it can go round and round. */
  private readonly wheel: RatingWheel
  private readonly turning = new Spring(0, 0.002, tokens['motion.wheel'])
  private readonly stage: PaperStage
  /** The place where the stamp waits, or `null` when it comes from outside of the window. */
  private rest: { x: number; y: number } | null = null
  private unit = 1
  /** The depth of the paper under the stamp. */
  private ground = PAGE_Z
  private from: Pose = { x: 0, y: 0, height: 0, tilt: 1 }
  private target: { x: number; y: number } | null = null
  private now: Pose = { x: 0, y: 0, height: 0, tilt: 1 }
  private time = 0
  /** The height at the start of the way back. It isn't 0 when the stamp didn't reach the paper. */
  private liftFrom = 0

  /** The stamp is on its way to the paper, and nothing is printed yet. */
  private isFalling = false

  private onBusy: (isBusy: boolean) => void = () => undefined
  private onPrint: () => void = () => undefined

  constructor(stage: PaperStage) {
    this.stage = stage
    this.wheel = new RatingWheel(stage.materials)
    this.feet = { rating: this.build('rating'), format: this.build('format') }
    this.feet.rating.add(this.wheel.group)
    this.tool.add(...Object.values(this.feet))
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

  private build(foot: StampFoot): Group {
    const { materials } = this.stage
    const wood = new SolidBuilder()
    const rubber = new SolidBuilder()
    const brass = new SolidBuilder()
    const outward = new Matrix4().makeRotationX(Math.PI / 2)
    const lift = (z: number) => new Matrix4().makeTranslation(0, 0, z).multiply(outward)
    if (foot === 'rating') {
      rubber.add(new CylinderGeometry(3.5, 3.7, 1.6, 36), lift(0.8))
      wood.add(new CylinderGeometry(4.5, 4.7, 4.4, 40), lift(3.8), 0.9, 7)
      RatingWheel.addHolder(brass)
    } else {
      rubber.add(new BoxGeometry(31, 1.6, 9.4), lift(0.8))
      wood.block({ x: -17, y: -6, z: 1.6, width: 34, height: 12, depth: 6, bevel: 1, grain: 'x', seed: 11 })
    }
    const start = foot === 'rating' ? 6 : 7.6
    brass.add(new CylinderGeometry(2.5, 2.7, 1.8, 32), lift(start + 0.9))
    // A turned handle: a thin neck and a pear for the palm.
    const profile = [[0, 0], [2, 0], [1.7, 2], [1.5, 5], [1.9, 9], [3.3, 14], [4.4, 18.6], [4.5, 21.5], [3.7, 24.6], [2, 26.4], [0, 27]] as const
    wood.add(new LatheGeometry(points(profile), 40), lift(start + 1.8), 0.72, 4)
    const group = new Group()
    group.add(new Mesh(wood.build(), materials.toolWood), new Mesh(rubber.build(), materials.rubber), new Mesh(brass.build(), materials.toolBrass))
    group.visible = false
    return group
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
    this.wheel.print()
  }

  lettersChanged() {
    this.wheel.lettersChanged()
  }

  /** The stamp waits on its pad while the reader writes a line. @param rest its place, or `null` without a pad */
  waitAt(rest: { x: number; y: number } | null, unit: number) {
    this.rest = rest
    this.unit = unit
    if (!rest) this.ground = PAGE_Z
    if (this.target) return
    if (rest) {
      this.wheel.print()
      this.show('rating', { ...rest, height: PAD_MM, tilt: REST_TILT })
    } else this.group.visible = false
    this.stage.onChange()
  }

  /** The place of the pad moves with its paper. */
  follow(offsetX: number, offsetY: number, z: number) {
    this.ground = z
    if (this.target || !this.rest) return
    this.show('rating', { x: this.rest.x + offsetX, y: this.rest.y + offsetY, height: PAD_MM, tilt: REST_TILT })
  }

  /**
   * Presses the stamp on a point of the window.
   *
   * @returns `true` when the stamp falls, and `onPrint` of `listen` follows. `false` without motion: the ink is there at once.
   */
  press(foot: StampFoot, x: number, y: number, unit: number): boolean {
    this.unit = unit
    if (prefersReducedMotion()) {
      playSound('stamp')
      return false
    }
    // A second press starts where the hand is now.
    this.from = this.target && this.group.visible ? { ...this.now } : this.away()
    this.target = { x, y }
    this.time = 0
    this.liftFrom = 0
    this.isFalling = true
    this.choose(foot)
    playSound('stamp', { delay: tokens['motion.stamp'] / 1000 })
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
      this.wheel.turnTo(next)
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
    this.wheel.turnTo(this.turning.value)
    this.stage.onChange()
    return isTurning
  }

  /** The book goes away, so the hand takes the stamp off the page. */
  withdraw() {
    if (!this.target) return
    const share = this.time / tokens['motion.stamp']
    if (share >= 1 + HOLD) return
    this.target = { x: this.now.x, y: this.now.y }
    this.liftFrom = this.now.height
    this.time = tokens['motion.stamp'] * (1 + HOLD)
  }

  /** The place before and after a press. */
  private away(): Pose {
    return this.rest ? { ...this.rest, height: PAD_MM, tilt: REST_TILT } : { x: window.innerWidth * 0.62, y: window.innerHeight + 120, height: 60, tilt: 1 }
  }

  private readonly step = (seconds: number): boolean => {
    const { target, from } = this
    if (!target) return false
    this.time += seconds * 1000
    const fall = tokens['motion.stamp']
    const share = this.time / fall
    if (this.isFalling && share >= 1) {
      this.isFalling = false
      this.onPrint()
    }
    if (share < 1) {
      // The hand brings the stamp over the place, and then it falls with all its weight.
      const across = ease(Math.min(1, share / 0.72))
      const down = Math.max(0, (share - 0.6) / 0.4) ** 2
      const height = from.height + (24 - from.height) * across
      this.show(null, { x: mix(from.x, target.x, across), y: mix(from.y, target.y, across), height: height * (1 - down), tilt: mix(from.tilt, 0.5, across) * (1 - down) })
    } else if (share < 1 + HOLD) {
      this.show(null, { ...target, height: 0, tilt: 0 })
    } else {
      const end = this.away()
      const part = Math.min(1, (share - 1 - HOLD) / LEAVE)
      const across = ease(part)
      const arc = Math.sin(Math.PI * Math.min(1, part * 1.1)) * 16
      this.show(null, { x: mix(target.x, end.x, across), y: mix(target.y, end.y, across), height: mix(this.liftFrom, end.height, across) + Math.max(0, arc), tilt: mix(0, end.tilt, across) })
      if (part === 1) {
        this.target = null
        if (this.rest) this.choose('rating')
        else this.group.visible = false
        this.stage.onChange()
        this.onBusy(false)
        return false
      }
    }
    this.stage.onChange()
    return true
  }

  private choose(foot: StampFoot) {
    for (const [name, group] of Object.entries(this.feet)) group.visible = name === foot
    this.group.visible = true
  }

  private show(foot: StampFoot | null, pose: Pose) {
    if (foot) this.choose(foot)
    this.now = pose
    this.place()
  }

  readonly place = () => {
    if (!this.group.visible) return
    const { x, y, height, tilt } = this.now
    // The height is in millimeters of the book, and the first call tells their size in the room.
    placeOnScreen(this.group, this.stage, x, y, this.ground, this.unit)
    const [turnX, turnY] = [tilt * TILT_X, tilt * 0.42]
    // A tilted stamp stands on the edge of its foot.
    const foot = this.feet.rating.visible ? RATING_FOOT : WORD_FOOT
    const edge = foot.width * Math.sin(turnY) + foot.height * Math.sin(turnX)
    placeOnScreen(this.group, this.stage, x, y, this.ground + (height + edge) * this.group.scale.x, this.unit)
    this.tool.rotation.set(turnX, turnY, 0)
    this.placeShade(height, edge)
  }

  /** The soft shadow below the foot: on the felt while the stamp is over its pad, and otherwise on the paper. Higher up, it is wider and paler. */
  private placeShade(height: number, edge: number) {
    const { rest, now, unit, shade } = this
    const isOverPad = rest !== null && Math.abs(now.x - rest.x) < (PAD.width / 2) * unit && Math.abs(now.y - rest.y) < (PAD.height / 2) * unit
    const above = Math.max(0, height - (isOverPad ? PAD_MM : 0))
    const { width, height: tall } = this.feet.rating.visible ? RATING_FOOT : WORD_FOOT
    const soft = SHADE.beside + above * SHADE.wider
    shade.scale.set(2 * (width + soft), 2 * (tall + soft), 1)
    shade.position.set(-SHADE.aside * (1 + above), -SHADE.aside * (1 + above), -above - edge + SHADE.over)
    const strength = shade.material.uniforms['uStrength']
    if (strength) strength.value = SHADE.strength / (1 + above / SHADE.fades)
  }

  dispose() {
    this.stage.motor.stop(this.step)
    this.stage.motor.stop(this.stepWheel)
    this.wheel.dispose()
    this.shade.material.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

/** The height of the ink pad with its felt, and its size. */
export const PAD_MM = 4.4
export const PAD = { width: 25, height: 17 }

const mix = (from: number, to: number, share: number) => from + (to - from) * share
const ease = (share: number) => share * share * (3 - 2 * share)
