import { Group, IcosahedronGeometry, Mesh, PlaneGeometry, type ShaderMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import type { strokeOf } from '../books/rubbing.ts'
import { createShadeMaterial } from '../materials/softMaterials.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { SOLID } from '../solids.ts'
import { placeOnScreen, type PaperStage } from './Papers.ts'
import { PAGE_Z } from './StampTool.ts'

/** The size of the rubber in millimeters of the book. A paper sleeve is around its upper part. */
export const RUBBER = { width: 17, height: 8.4, depth: 6.4 }
const SLEEVE = { from: 4.2, width: 11.5, thick: 0.35 }
/** How the rubber lies in the hand: turned on the paper, and tilted to the side to which it goes. */
const TURN = 0.3
const LEAN = 0.2
/** The hand lifts the rubber so far on its way. */
const LIFT_MM = 15
/** Below the window, the rubber is in front of the floor. */
const AWAY_HEIGHT = 150
/** The rubber goes back and forth while it goes along a row. */
const SHAKE = { times: 5, wide: 3.2, high: 0.9 }
const CRUMBS = 26
/** The crumbs fall off the page, in CSS pixels for one second in the second. */
const FALL = 5200
const SHADE = { beside: 3.6, wider: 0.5, fades: 14, strength: 0.7 }

type Stroke = ReturnType<typeof strokeOf>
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
interface Pose extends Point {
  /** The distance from the paper in millimeters of the book. */
  height: number
  /** From -1 to 1. */
  lean: number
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
  /** The rubber is away from the text. It isn't called when another job or [withdraw] ends this one. */
  onDone: () => void
}

/** The rubber for a crossed-out line. As the rubber stamp, it has its place on the window. */
export class RubberTool {
  readonly group = new Group()
  /** The rubber leans. Its shadow lies flat on the paper. */
  private readonly rubber = new Group()
  private readonly body = new Group()
  private readonly shade: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly crumbs: { mesh: Mesh; at: Point | null }[]
  private readonly stage: PaperStage
  private unit = 1
  private job: RubbingJob | null = null
  private phase: 'away' | 'comes' | 'rubs' | 'leaves' | 'rests' = 'away'
  private time = 0
  private rubbed = 0
  private from: Pose = { x: 0, y: 0, height: 0, lean: 0 }
  private now: Pose = this.from
  private onState: (state: RubberState) => void = () => undefined
  private holdsPad = false
  private homeX = 0
  private z = PAGE_Z
  private onPlace: RubbingJob['onPlace']

  constructor(stage: PaperStage) {
    this.stage = stage
    const { materials } = stage
    const { width, height, depth } = RUBBER
    const block = new SolidBuilder()
    block.block({ x: -width / 2, y: -height / 2, z: 0, width, height, depth, bevel: 1.5, crown: 0.35, grain: 'x', seed: 5 })
    const sleeve = new SolidBuilder()
    const { from, width: wide, thick } = SLEEVE
    sleeve.block({ x: width / 2 - wide - 1.2, y: -height / 2 - thick, z: from - 2.4, width: wide, height: height + 2 * thick, depth: depth - from + 2.4 + thick, bevel: 0.5, grain: 'x', seed: 6 })
    this.body.add(new Mesh(block.build(), materials.eraser), new Mesh(sleeve.build(), materials.eraserSleeve))
    // As for the stamp, a real shadow falls far beside the rubber.
    this.body.traverse((object) => {
      object.receiveShadow = true
      object.userData[SOLID] = true
    })
    this.shade = new Mesh(new PlaneGeometry(1, 1), createShadeMaterial(tokens['color.shadow'], 0, true))
    this.rubber.add(this.body, this.shade)
    const crumb = new IcosahedronGeometry(0.42, 0)
    this.crumbs = Array.from({ length: CRUMBS }, (_, index) => {
      const mesh = new Mesh(crumb, materials.eraserCrumb)
      const size = 0.55 + 0.6 * random(index, 3)
      mesh.scale.set(size * (1.4 + random(index, 4)), size, size)
      mesh.rotation.set(random(index, 5) * 6, random(index, 6) * 6, random(index, 7) * 6)
      const holder = new Group()
      holder.add(mesh)
      this.group.add(holder)
      return { mesh, at: null }
    })
    this.group.add(this.rubber)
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
      return
    }
    const first = job.strokes[0]
    if (first) this.homeX = first.left + first.width / 2
    this.from = this.phase === 'away' ? this.away() : { ...this.now }
    this.job = job
    this.rubbed = 0
    this.start('comes')
    this.group.visible = true
    this.rubber.visible = true
    this.tell()
    this.stage.motor.start(this.step)
  }

  /** The hand takes the rubber away: the line stays, or the book goes back. */
  withdraw() {
    if (this.phase === 'away') return
    this.job = null
    this.from = { ...this.now }
    this.start('leaves')
    this.tell()
    this.stage.motor.start(this.step)
  }

  /** The rubber lies still and waits for the second press. */
  get isWaiting(): boolean {
    return this.phase === 'rests'
  }

  /** The place below the window, under the text. */
  private away(): Pose {
    return { x: this.homeX, y: window.innerHeight + 100, height: AWAY_HEIGHT, lean: 0 }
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
    this.stage.onChange()
    return this.phase !== 'away' && this.phase !== 'rests'
  }

  private come() {
    const first = this.job?.strokes[0]
    if (!first) return
    const share = Math.min(1, this.time / (tokens['motion.rub'] * 0.9))
    const across = ease(share)
    const to = { x: first.isBack ? first.left + first.width : first.left, y: first.top + first.height / 2 }
    // The hand lifts the rubber at once, so it goes over the things on the pocket and not through them.
    const up = LIFT_MM * Math.min(1, share / 0.25) * (1 - Math.max(0, (share - 0.7) / 0.3) ** 2)
    this.show({ x: mix(this.from.x, to.x, across), y: mix(this.from.y, to.y, across), height: Math.max(up, this.from.height * (1 - across)), lean: mix(this.from.lean, 1, across) })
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
    const along = stroke.isBack ? 1 - share : share
    const wave = Math.sin(share * SHAKE.times * 2 * Math.PI)
    const x = stroke.left + stroke.width * along + wave * Math.min(SHAKE.wide * this.unit, stroke.width / 6)
    const y = stroke.top + stroke.height / 2 + Math.cos(share * SHAKE.times * 2 * Math.PI) * SHAKE.high * this.unit
    this.show({ x, y, height: 0, lean: (stroke.isBack ? -1 : 1) * (0.4 + 0.6 * wave) })
    this.rubbed = Math.max(this.rubbed, done)
    job.onRub(this.rubbed)
    this.crumbs.forEach((crumb, each) => {
      if (crumb.at || this.rubbed / all < (each + 0.6) / this.crumbs.length) return
      crumb.at = { x: x + (random(each, 1) - 0.5) * 9 * this.unit, y: y + (0.15 + random(each, 2) * 0.55) * stroke.height }
      this.placeCrumb(crumb, 0)
    })
    if (done < all) return
    this.from = { ...this.now }
    this.start('leaves')
  }

  private leave() {
    const share = Math.min(1, this.time / (tokens['motion.rub'] * 1.15))
    const across = ease(share)
    const { job, from } = this
    // The book can move at the same time, so a rubber that goes away goes up first.
    const up = job?.rest ? across : Math.min(1, share * 6)
    const end: Pose = job?.rest ? { ...job.rest, height: 0, lean: 0 } : this.away()
    const arc = Math.sin(Math.PI * share) * LIFT_MM
    this.show({ x: mix(from.x, end.x, across), y: mix(from.y, end.y, across), height: mix(from.height, end.height, up) + arc, lean: mix(from.lean, end.lean, across) })
    const seconds = this.time / 1000
    for (const crumb of this.crumbs) this.placeCrumb(crumb, seconds)
    if (share < 1) return
    this.job = null
    for (const crumb of this.crumbs) {
      crumb.at = null
      crumb.mesh.visible = false
    }
    if (job?.rest) this.phase = 'rests'
    else this.hide()
    this.tell()
    job?.onDone()
  }

  private hide() {
    this.phase = 'away'
    this.rubber.visible = false
    this.group.visible = false
    this.onPlace?.(null)
    for (const { mesh } of this.crumbs) mesh.visible = false
  }

  private show(pose: Pose) {
    this.now = pose
    this.place()
  }

  private placeCrumb({ mesh, at }: { mesh: Mesh; at: Point | null }, seconds: number) {
    mesh.visible = at !== null
    if (!at || !mesh.parent) return
    // The hand blows them off the paper: a little to the reader, and then down.
    placeOnScreen(mesh.parent, this.stage, at.x, at.y + (FALL * seconds ** 2) / 2, this.z + 0.4 + Math.min(1, seconds * 8) * 8, this.unit)
  }

  readonly place = () => {
    if (!this.rubber.visible) return
    const { x, y, height, lean } = this.now
    placeOnScreen(this.rubber, this.stage, x, y, this.z, this.unit)
    // A rubber that leans stands on its edge.
    const edge = (RUBBER.width / 2) * Math.sin(Math.abs(lean) * LEAN) + 0.1
    placeOnScreen(this.rubber, this.stage, x, y, this.z + (height + edge) * this.rubber.scale.x, this.unit)
    this.body.rotation.set(0, lean * LEAN, TURN)
    const soft = SHADE.beside + height * SHADE.wider
    this.shade.scale.set(RUBBER.width + 2 * soft, RUBBER.height + 2 * soft, 1)
    this.shade.rotation.z = TURN
    this.shade.position.set(-0.4 * (1 + height * 0.35), -0.4 * (1 + height * 0.35), -height - edge + 0.12)
    this.onPlace?.(this.outline())
    const strength = this.shade.material.uniforms['uStrength']
    if (strength) strength.value = SHADE.strength / (1 + height / SHADE.fades)
  }

  /** The rubber with its sleeve on the window. */
  private outline(): Point[] {
    const { x, y } = this.now
    const [wide, high] = [(RUBBER.width / 2) * this.unit, (RUBBER.height / 2 + SLEEVE.thick) * this.unit]
    const [cos, sin] = [Math.cos(-TURN), Math.sin(-TURN)]
    return [[-wide, -high], [wide, -high], [wide, high], [-wide, high]].map(([dx = 0, dy = 0]) => ({ x: x + dx * cos - dy * sin, y: y + dx * sin + dy * cos }))
  }

  dispose() {
    this.stage.motor.stop(this.step)
    this.shade.material.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

/** Always the same number from 0 to 1 for a crumb, so each run has the same picture. */
const random = (index: number, seed: number) => {
  const value = Math.sin(index * 12.9898 + seed * 78.233) * 43758.5453
  return value - Math.floor(value)
}
const mix = (from: number, to: number, share: number) => from + (to - from) * share
const ease = (share: number) => share * share * (3 - 2 * share)
