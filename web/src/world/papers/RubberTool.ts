import { Group, Mesh, PlaneGeometry, Vector3, type ShaderMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import type { Stroke } from '../books/rubbing.ts'
import { createShadeMaterial } from '../materials/softMaterials.ts'
import { SOLID } from '../solids.ts'
import { outlineOf } from './cutOut.ts'
import { placeOnScreen, type PaperStage } from './Papers.ts'
import { RubberCrumbs } from './RubberCrumbs.ts'
import { buildRubber, buildSleeve, OUTLINE, RUBBER, WORN } from './rubberForm.ts'
import { PAGE_Z } from './StampTool.ts'

/**
 * How the hand holds the rubber, in radians. `pitch`: how far the sleeve is up from the paper, so only the end of the rubber touches it. `yaw`: the
 * direction on the paper from the rubbing end to the hand, against the clock.
 */
const HELD = {
  way: { pitch: 0.92, yaw: -0.82 },
  work: { pitch: 0.58, yaw: -0.52 },
  rest: { pitch: 0, yaw: 0.3 },
}
/** The hand turns a little with each move. */
const SWING = { pitch: 0.07, yaw: 0.13 }
/** The hand lifts the rubber so far on its way. */
const LIFT_MM = 15
/** Below the window, the rubber is in front of the floor. */
const AWAY_HEIGHT = 150
/** The rubber goes back and forth while it goes along a row. */
const SHAKE = { times: 5, wide: 3.2, high: 0.9 }
/** The part of a row that the rubbing end covers, in millimeters. */
const END_MM = 7
/** One crumb for so many millimeters of ink. */
const CRUMB_EVERY = 1.5
/** The shadow below the rubber, and the dark line where its end touches the paper. In millimeters. */
const SHADE = { beside: 3, wider: 0.45, aside: 0.32, fades: 15, strength: 0.72 }
const TOUCH = { wide: 7.5, high: 12, strength: 0.6, fades: 2.5 }

type Held = Pick<Pose, 'pitch' | 'yaw'>
export interface RubberState {
  /** The rubber passes over the text of the page. */
  isBusy: boolean
  /** The rubber needs the place of the ink pad. */
  holdsPad: boolean
  isAway: boolean
}

export const NO_RUBBER: RubberState = { isBusy: false, holdsPad: false, isAway: true }

interface Point {
  x: number
  y: number
}
/** The place is the one of the end that rubs. */
interface Pose extends Point {
  /** The distance from the paper in millimeters of the book. */
  height: number
  pitch: number
  yaw: number
}

export interface RubbingJob {
  /** The rows of the text on the window. The rubber takes one after the other. */
  strokes: readonly Stroke[]
  unit: number
  /** The rubber waits here for the next step. Without a place, the hand takes it away. */
  rest: Point | null
  /** The place where the rubber waits is the place of the ink pad. */
  holdsPad: boolean
  /** The depth of the paper in the room. Without it, the rubber is on the page of an open book. */
  z?: number
  /** Tells where the rubber is on the window, for the words of a paper that are over the 3D scene. `null`: it is away. */
  onPlace?: (outline: readonly Point[] | null) => void
  /** @param rubbed the finished strokes, with a part of the present one */
  onRub: (rubbed: number) => void
  /** The rubber and its crumbs are away from the text. It isn't called when another job or [withdraw] ends this one. */
  onDone: () => void
  /** The rubber doesn't work for this job anymore: it is done, or another job or [withdraw] ended it. */
  onLeft?: () => void
}

/** The rubber for a crossed-out line. As the rubber stamp, it has its place on the window. */
export class RubberTool {
  readonly group = new Group()
  /** The rubber leans. Its shadows lie flat on the paper. */
  private readonly rubber = new Group()
  private readonly body = new Group()
  private readonly shade: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly touch: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly crumbs: RubberCrumbs
  private readonly stage: PaperStage
  private unit = 1
  private job: RubbingJob | null = null
  private phase: 'away' | 'comes' | 'rubs' | 'leaves' | 'rests' = 'away'
  private time = 0
  private rubbed = 0
  /** The ink since the last crumb, in millimeters. */
  private worn = 0
  private from: Pose = { x: 0, y: 0, height: 0, ...HELD.way }
  private now: Pose = this.from
  private onState: (state: RubberState) => void = () => undefined
  private holdsPad = false
  private homeX = 0
  private z = PAGE_Z
  private onPlace: RubbingJob['onPlace']
  private readonly corner = new Vector3()

  constructor(stage: PaperStage) {
    this.stage = stage
    const { materials } = stage
    this.body.add(new Mesh(buildRubber(), materials.eraser), new Mesh(buildSleeve(), materials.eraserSleeve))
    // First the end goes up, and then the hand turns on the paper.
    this.body.rotation.order = 'ZYX'
    // As for the stamp, a real shadow falls far beside the rubber.
    this.body.traverse((object) => {
      object.receiveShadow = true
      object.userData[SOLID] = true
    })
    const shade = () => new Mesh(new PlaneGeometry(1, 1), createShadeMaterial(tokens['color.shadow'], 0, true))
    this.shade = shade()
    this.touch = shade()
    this.rubber.add(this.body, this.shade, this.touch)
    this.crumbs = new RubberCrumbs(materials.eraserCrumb)
    this.group.add(this.rubber, this.crumbs.mesh)
    this.hide()
  }

  listen(onState: (state: RubberState) => void) {
    this.onState = onState
  }

  private tell() {
    const isAway = this.phase === 'away'
    this.onState({ isBusy: !isAway && this.phase !== 'rests', holdsPad: !isAway && this.holdsPad, isAway })
  }

  /** Rubs a text out. A rubber that is on its way goes there from its place. */
  rub(job: RubbingJob) {
    this.unit = job.unit
    this.holdsPad = job.holdsPad
    this.z = job.z ?? PAGE_Z
    this.onPlace = job.onPlace
    if (prefersReducedMotion()) {
      playSound('rub')
      job.onRub(job.strokes.length)
      job.onDone()
      job.onLeft?.()
      return
    }
    const first = job.strokes[0]
    if (first) this.homeX = first.left + first.width / 2
    this.from = this.phase === 'away' ? this.away() : { ...this.now }
    const { job: before } = this
    this.job = job
    this.rubbed = this.worn = 0
    this.start('comes')
    this.group.visible = true
    this.rubber.visible = true
    this.tell()
    before?.onLeft?.()
    this.stage.motor.start(this.step)
  }

  /** The hand takes the rubber away: the line stays, or the book goes back. */
  withdraw() {
    if (this.phase === 'away') return
    const { job } = this
    this.job = null
    this.crumbs.letGo()
    this.from = { ...this.now }
    this.start('leaves')
    this.tell()
    job?.onLeft?.()
    this.stage.motor.start(this.step)
  }

  /** The rubber lies still and waits for the second press. */
  get isWaiting(): boolean {
    return this.phase === 'rests'
  }

  /** The place below the window, under the text, where the hand is. */
  private away(): Pose {
    return { x: this.homeX + 40 * this.unit, y: window.innerHeight + 100, height: AWAY_HEIGHT, ...HELD.way }
  }

  /** The rubber lies flat, with its middle on this point. */
  private lying({ x, y }: Point): Pose {
    const { pitch, yaw } = HELD.rest
    const long = (RUBBER.width / 2 - WORN) * this.unit
    return { x: x - Math.cos(yaw) * long, y: y + Math.sin(yaw) * long, height: 0, pitch, yaw }
  }

  private start(phase: RubberTool['phase']) {
    this.phase = phase
    this.time = 0
  }

  private readonly step = (seconds: number): boolean => {
    this.time += seconds * 1000
    if (this.phase === 'comes') this.come()
    else if (this.phase === 'rubs') this.rubOn()
    else if (this.phase === 'leaves') this.leave()
    this.crumbs.step(seconds, this.unit, window.innerHeight)
    if (this.phase === 'leaves' && this.time >= LEAVE_MS && this.crumbs.isEmpty) this.end()
    this.stage.onChange()
    return this.phase !== 'away' && (this.phase !== 'rests' || !this.crumbs.isEmpty)
  }

  private come() {
    const first = this.job?.strokes[0]
    if (!first) return
    const share = Math.min(1, this.time / (tokens['motion.rub'] * 0.9))
    const across = ease(share)
    const to = { x: first.isBack ? first.left + first.width : first.left, y: first.top + first.height / 2 }
    // The hand lifts the rubber at once, so it goes over the things on the pocket and not through them.
    const up = LIFT_MM * Math.min(1, share / 0.25) * (1 - Math.max(0, (share - 0.7) / 0.3) ** 2)
    this.show({ x: mix(this.from.x, to.x, across), y: mix(this.from.y, to.y, across), height: Math.max(up, this.from.height * (1 - across) ** 2), ...this.turn(this.from, HELD.work, across) })
    if (share === 1) {
      this.start('rubs')
      playSound('rub')
    }
  }

  private rubOn() {
    const { job } = this
    if (!job) return
    const all = job.strokes.length
    const done = Math.min(all, this.time / tokens['motion.rub'])
    const index = Math.min(all - 1, Math.floor(done))
    if (index > Math.floor(this.rubbed) && index < all) playSound('rub')
    const stroke = job.strokes[index]
    if (!stroke) return
    const share = done - index
    const wave = Math.sin(share * SHAKE.times * 2 * Math.PI)
    // The end of the rubber goes back and forth, and the ink is gone up to the farthest place where it was.
    const wide = Math.min(SHAKE.wide * this.unit, stroke.width / 6)
    const along = Math.min(1, Math.max(0, share + (wave * wide) / stroke.width))
    const high = Math.max(SHAKE.high, (stroke.height / this.unit - END_MM) / 2) * this.unit
    const x = stroke.left + stroke.width * (stroke.isBack ? 1 - along : along)
    const y = stroke.top + stroke.height / 2 + Math.cos(share * SHAKE.times * 2 * Math.PI) * high
    const side = stroke.isBack ? -1 : 1
    this.show({ x, y, height: 0, pitch: HELD.work.pitch + SWING.pitch * wave, yaw: HELD.work.yaw - SWING.yaw * wave * side })
    const rubbed = Math.min(all, Math.max(this.rubbed, share === 1 ? all : index + along))
    this.worn += ((rubbed - this.rubbed) * stroke.width) / this.unit
    this.rubbed = rubbed
    job.onRub(rubbed)
    for (; this.worn > CRUMB_EVERY; this.worn -= CRUMB_EVERY) this.crumbs.add(x, y, side)
    if (done < all) return
    this.from = { ...this.now }
    this.start('leaves')
    this.crumbs.letGo()
  }

  private leave() {
    const share = Math.min(1, this.time / LEAVE_MS)
    const across = ease(share)
    const { job, from } = this
    // The book can move at the same time as a rubber that somebody takes away, so that one goes up first. In the other case, it stays in the light of
    // the page until it is over the edge.
    const up = job ? across ** 2 : Math.min(1, share * 6)
    const end = job?.rest ? this.lying(job.rest) : this.away()
    const arc = Math.sin(Math.PI * share) * LIFT_MM
    this.show({ x: mix(from.x, end.x, across), y: mix(from.y, end.y, across), height: mix(from.height, end.height, up) + arc, ...this.turn(from, end, across) })
  }

  private turn(from: Held, to: Held, share: number): Held {
    return { pitch: mix(from.pitch, to.pitch, share), yaw: mix(from.yaw, to.yaw, share) }
  }

  /** The rubber is at its place, and no crumb is on its way. */
  private end() {
    const { job } = this
    this.job = null
    if (job?.rest) this.phase = 'rests'
    else this.hide()
    this.tell()
    job?.onDone()
    job?.onLeft?.()
  }

  private hide() {
    this.phase = 'away'
    this.rubber.visible = false
    this.group.visible = false
    this.onPlace?.(null)
    this.crumbs.clear()
  }

  private show(pose: Pose) {
    this.now = pose
    this.place()
  }

  readonly place = () => {
    if (!this.group.visible) return
    // The crumbs have their places on the window, so their mesh begins at its corner.
    placeOnScreen(this.crumbs.mesh, this.stage, 0, 0, this.z + 0.1, this.unit)
    if (!this.rubber.visible) return
    const { x, y, height, pitch, yaw } = this.now
    placeOnScreen(this.rubber, this.stage, x, y, this.z, this.unit)
    placeOnScreen(this.rubber, this.stage, x, y, this.z + height * this.rubber.scale.x, this.unit)
    const [sin, cos] = [Math.sin(pitch), Math.cos(pitch)]
    // The worn edge touches the paper at the place of the pose, also when the hand goes up.
    const back = -WORN * (cos - sin)
    this.body.rotation.set(0, -pitch, yaw)
    this.body.position.set(back * Math.cos(yaw), back * Math.sin(yaw), WORN * (1 - sin - cos) + 0.45)
    this.placeShade(this.now)
    this.onPlace?.(this.outline())
  }

  /** The middle of the rubber is higher than its end, so its shadow is softer and farther to the side than the dark line at the end. */
  private placeShade({ height, pitch, yaw }: Pose) {
    const { shade, touch } = this
    const long = RUBBER.width * Math.cos(pitch)
    const middle = height + (RUBBER.width / 2) * Math.sin(pitch)
    const soft = SHADE.beside + middle * SHADE.wider
    const aside = -0.4 - middle * SHADE.aside
    shade.scale.set(long + 2 * soft, RUBBER.height + 2 * soft, 1)
    shade.position.set((long / 2 - WORN) * Math.cos(yaw) + aside, (long / 2 - WORN) * Math.sin(yaw) + aside, 0.12 - height)
    touch.scale.set(TOUCH.wide, TOUCH.high, 1)
    touch.position.set(0, 0, 0.2 - height)
    shade.rotation.z = touch.rotation.z = yaw
    setStrength(shade, SHADE.strength / (1 + middle / SHADE.fades))
    setStrength(touch, TOUCH.strength / (1 + height / TOUCH.fades))
  }

  /** The rubber with its sleeve on the window. Its upper part is nearer to the reader, so it looks a little larger. */
  private outline(): Point[] {
    this.rubber.updateMatrixWorld()
    const { innerWidth: width, innerHeight: height } = window
    return outlineOf(OUTLINE.map((corner) => {
      const { x, y, z } = this.corner.copy(corner).applyMatrix4(this.body.matrixWorld)
      const [low, high] = [this.stage.pointAt(0, 0, z), this.stage.pointAt(1, 1, z)]
      return { x: ((x - low.x) / (high.x - low.x)) * width, y: ((y - low.y) / (high.y - low.y)) * height }
    }))
  }

  dispose() {
    this.stage.motor.stop(this.step)
    this.shade.material.dispose()
    this.touch.material.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

const LEAVE_MS = tokens['motion.rub'] * 1.15
const setStrength = ({ material }: Mesh<PlaneGeometry, ShaderMaterial>, value: number) => {
  const { uStrength } = material.uniforms
  if (uStrength) uStrength.value = value
}
const mix = (from: number, to: number, share: number) => from + (to - from) * share
const ease = (share: number) => share * share * (3 - 2 * share)
