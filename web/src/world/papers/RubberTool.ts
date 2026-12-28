import { Group, Mesh, PlaneGeometry, Vector3, type ShaderMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import type { Stroke } from '../books/rubbing.ts'
import { createShadeMaterial } from '../materials/softMaterials.ts'
import { SOLID } from '../solidMarks.ts'
import { outlineOf } from './cutOut.ts'
import { placeOnScreen, type PaperStage } from './Papers.ts'
import { RubberCrumbs } from './RubberCrumbs.ts'
import { ease, HELD, mix, RubberRows, type RubberPlace, type RubberPose } from './rubberRows.ts'
import { buildRubber, buildSleeve, OUTLINE, RUBBER, WORN } from './rubberForm.ts'
import { PAGE_Z } from '../depths.ts'

/** The hand lifts the rubber so far on its way. */
const LIFT_MM = 15
/** Below the window, the rubber is in front of the floor. */
const AWAY_HEIGHT = 150
/** One crumb for so many millimeters of ink. */
const CRUMB_EVERY = 1.5
/** The shadow below the rubber, and the dark line where its end touches the paper. In millimeters. */
const SHADE = { beside: 3, wider: 0.45, aside: 0.32, fades: 15, strength: 0.72 }
const TOUCH = { wide: 7.5, high: 12, strength: 0.6, fades: 2.5 }

type Held = Pick<RubberPose, 'pitch' | 'yaw'>
export interface RubberState {
  /** The rubber passes over the text of the page. */
  isBusy: boolean
  /** The rubber needs the place of the ink pad. */
  holdsPad: boolean
  isAway: boolean
}

export const NO_RUBBER: RubberState = { isBusy: false, holdsPad: false, isAway: true }

export interface RubbingJob {
  /** The rows of the text on the window. The rubber takes one after the other. */
  strokes: readonly Stroke[]
  unit: number
  /** The rubber waits here for the next step. Without a place, the hand takes it away. */
  rest: RubberPlace | null
  /** The place where the rubber waits is the place of the ink pad. */
  holdsPad: boolean
  /** The depth of the paper in the room. Without it, the rubber is on the page of an open book. */
  z?: number
  /** Tells where the rubber is on the window, for the words of a paper that are over the 3D scene. `null`: it is away. */
  onPlace?: (outline: readonly RubberPlace[] | null) => void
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
  /** The time of the way to the first row, and the height of its arc. */
  private way = { ms: 0, lift: 0 }
  private rows: RubberRows | null = null
  /** The row under the rubber. */
  private row = 0
  private phase: 'away' | 'comes' | 'rubs' | 'leaves' | 'rests' = 'away'
  private time = 0
  private rubbed = 0
  /** The ink since the last crumb, in millimeters. */
  private worn = 0
  private from: RubberPose = { x: 0, y: 0, height: 0, ...HELD.way }
  private now: RubberPose = this.from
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
    this.rows = new RubberRows(job.strokes, job.unit, tokens['motion.rub'])
    // A rubber that is almost there doesn't wait over the row.
    this.way = this.phase === 'away' ? { ms: tokens['motion.rub'] * 0.9, lift: LIFT_MM } : this.rows.wayFrom(this.from, LIFT_MM)
    this.row = 0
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
  private away(): RubberPose {
    return { x: this.homeX + 40 * this.unit, y: window.innerHeight + 100, height: AWAY_HEIGHT, ...HELD.way }
  }

  /** The rubber lies flat, with its middle on this point. */
  private lying({ x, y }: RubberPlace): RubberPose {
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
    if (!first || !this.rows) return
    const share = Math.min(1, this.time / this.way.ms)
    const across = ease(share)
    const to = this.rows.edgeOf(first, 0)
    // The hand lifts the rubber at once, so it goes over the things on the pocket and not through them.
    const up = this.way.lift * Math.min(1, share / 0.25) * (1 - Math.max(0, (share - 0.7) / 0.3) ** 2)
    this.show({ x: mix(this.from.x, to.x, across), y: mix(this.from.y, to.y, across), height: Math.max(up, this.from.height * (1 - across) ** 2), ...this.turn(this.from, HELD.work, across) })
    if (share === 1) {
      this.start('rubs')
      playSound('rub')
    }
  }

  private rubOn() {
    const { job, rows } = this
    const now = rows?.at(this.time)
    if (!job || !now) return
    const { pose, row, along, isDone } = now
    this.show(pose)
    if (row > this.row) {
      this.row = row
      playSound('rub')
    }
    const rubbed = Math.min(job.strokes.length, Math.max(this.rubbed, row + along))
    this.worn += ((rubbed - this.rubbed) * (job.strokes[row]?.width ?? 0)) / this.unit
    this.rubbed = rubbed
    job.onRub(rubbed)
    for (; this.worn > CRUMB_EVERY; this.worn -= CRUMB_EVERY) this.crumbs.add(pose.x, pose.y, job.strokes[row]?.isBack ? -1 : 1)
    if (!isDone) return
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

  private show(pose: RubberPose) {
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
  private placeShade({ height, pitch, yaw }: RubberPose) {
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
  private outline(): RubberPlace[] {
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
