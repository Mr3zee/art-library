import { Group, type Object3D } from 'three'
import { tokens } from '../../design/design.ts'
import type { Materials } from '../materials/materials.ts'
import { Spring, type Motor } from '../springs.ts'
import { smooth } from '../books/pose.ts'
import { cutOut, type Placement, type Point } from './cutOut.ts'
import type { Rect } from './rect.ts'

/** Where the middle of a paper is on the window, in CSS pixels. */
export interface ScreenPose {
  x: number
  y: number
  /** The size, in parts of the size in front of the reader. */
  scale: number
  /** In radians, clockwise. */
  angle: number
  /** The depth in millimeters of the room. */
  z: number
}

export interface PaperSpec {
  /** The text on the paper. Its CSS gives it the place of `rect`. */
  element: HTMLElement
  rect: Rect
  z: number
  /** CSS pixels for one unit of the 3D part. */
  unit: number
  /** Where the paper comes from and where it goes back. The place can move. */
  home: () => ScreenPose
  parts: readonly Object3D[]
  /** The angle in front of the reader, in radians, clockwise. */
  tilt?: number
  /** The paper stands in a drawer: first its lower edge comes up out of it, and then the paper comes to the reader. */
  stands?: {
    /** The drawer is open far enough. */
    canRise: () => boolean
    /** How far the drawer is from the place that `rect` expects, in CSS pixels. The camera can move to the side. */
    drift: () => number
  }
  /** Called with the distance from the rest in CSS pixels and with the depth, for a tool that stands on the paper. */
  onPlace?: (x: number, y: number, z: number) => void
  /** Called with the part of the way, from 0 at the home to 1 in front of the reader. */
  onWay?: (value: number) => void
  /** Called when the paper comes to rest in front of the reader, and when it moves again. */
  onStill?: (isStill: boolean) => void
  dispose: () => void
}

/** The part of the way after which the lower edge of a paper is above its drawer. */
const RISEN = 0.4
const TURN = { duration: tokens['motion.turn'] / 1000, bounce: 0 }

/** What the papers need from the engine. */
export interface PaperStage {
  motor: Motor
  materials: Materials
  /** A point of the room at the depth `z` under a point of the window from 0 to 1. */
  pointAt: (x: number, y: number, z: number) => { x: number; y: number }
  onChange: () => void
}

/**
 * The papers and the tools in front of the reader. All of them have their place on the window, so a paper of the 3D scene
 * and the DOM text on it take the same numbers. The text rides on its paper: each frame of a motion moves both.
 */
export class Papers {
  readonly group = new Group()
  readonly stage: PaperStage
  private readonly papers = new Set<Paper>()
  /** The back edge of the front desk on the window, or `null` when the desk isn't in the view. */
  private edge: number | null = null

  constructor(stage: PaperStage) {
    this.stage = stage
  }

  /** The desk is in front of the papers of the room, so it hides their words too. */
  cutBelow(edge: number | null) {
    if (this.edge === edge) return
    this.edge = edge
    for (const paper of this.papers) paper.cutBelow(edge)
  }

  add(spec: PaperSpec): Paper {
    const paper = new Paper(spec, this.stage)
    this.papers.add(paper)
    this.group.add(paper.group)
    paper.cutBelow(this.edge)
    return paper
  }

  remove(paper: Paper) {
    if (!this.papers.delete(paper)) return
    this.group.remove(paper.group)
    paper.dispose()
    this.stage.onChange()
  }

  /** The camera moved. */
  readonly place = () => {
    for (const paper of this.papers) paper.place()
  }

  /** Cuts the things in front of the papers out of their texts. @param things their outlines on the window, and the depth of their backs */
  uncover(things: readonly { outline: readonly Point[]; z: number }[]) {
    for (const paper of this.papers) paper.uncover(things.filter(({ z }) => z > paper.depth).map(({ outline }) => outline))
  }

  /** For the tests. */
  get all(): Paper[] {
    return [...this.papers]
  }

  dispose() {
    for (const paper of [...this.papers]) this.remove(paper)
  }
}

export class Paper {
  readonly group = new Group()
  private readonly spec: PaperSpec
  private readonly stage: PaperStage
  private readonly way = new Spring(0, 0.0006, tokens['motion.paper'])
  private onGone: (() => void) | null = null
  /** A half turn of the paper, from 0 to 1. The other side is in front from the middle on. */
  private readonly turn = new Spring(0, 0.002, TURN)
  private onSide: (() => void) | null = null
  /** The distance to a new place in the same window, for example when the book beside the slip closes. */
  private readonly shiftX = new Spring(0, 0.1, tokens['motion.paper'])
  private readonly shiftY = new Spring(0, 0.1, tokens['motion.paper'])
  private edge: number | null = null
  private isStill = false
  private window = { width: window.innerWidth, height: window.innerHeight }

  private at: Placement = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1 }

  constructor(spec: PaperSpec, stage: PaperStage) {
    this.spec = spec
    this.stage = stage
    this.group.add(...spec.parts)
    this.place()
  }

  get element(): HTMLElement {
    return this.spec.element
  }

  cutBelow(edge: number | null) {
    if (this.edge !== null && edge === null) this.element.style.clipPath = ''
    this.edge = edge
    this.place()
  }

  open() {
    this.onGone = null
    this.way.aim(1)
    this.stage.motor.start(this.step)
  }

  /** @param onGone the paper is at its home, and the caller can remove it */
  close(onGone: () => void) {
    this.onGone = onGone
    this.way.aim(0)
    this.stage.motor.start(this.step)
  }

  /** Turns the paper over. @param onSide the paper shows only its edge now, so the text can change */
  turnOver(onSide: () => void) {
    const isTurning = this.onSide !== null
    this.onSide = onSide
    if (isTurning) return
    this.turn.jump(0)
    this.turn.aim(1)
    this.stage.motor.start(this.step)
  }

  /** The window has a new size, or the paper gets another place in it. Then it goes there. */
  setRect(rect: Rect, unit: number) {
    const { rect: old } = this.spec
    const { innerWidth: width, innerHeight: height } = window
    const isSameWindow = this.window.width === width && this.window.height === height
    this.window = { width, height }
    const [x, y] = [old.left + old.width / 2 - rect.left - rect.width / 2, old.top + old.height / 2 - rect.top - rect.height / 2]
    if (!isSameWindow) {
      this.shiftX.jump(0)
      this.shiftY.jump(0)
    } else if (x !== 0 || y !== 0) {
      this.shiftX.jump(this.shiftX.value + x)
      this.shiftY.jump(this.shiftY.value + y)
      this.shiftX.aim(0)
      this.shiftY.aim(0)
      this.stage.motor.start(this.step)
    }
    this.spec.rect = rect
    this.spec.unit = unit
    this.place()
    this.stage.onChange()
  }

  private readonly step = (seconds: number): boolean => {
    if (this.way.target === 1 && this.way.value === 0 && this.spec.stands?.canRise() === false) {
      this.place()
      return true
    }
    // A paper that goes away doesn't swing back over its home.
    const isComing = this.way.step(seconds) && !(this.way.target === 0 && this.way.value <= 0.002)
    if (!isComing) this.way.jump(this.way.target)
    const isShifting = [this.shiftX.step(seconds), this.shiftY.step(seconds)].includes(true)
    const isTurning = this.turn.step(seconds)
    if (this.onSide && this.turn.value >= 0.5) {
      this.onSide()
      this.onSide = null
    }
    if (!isTurning) this.turn.jump(0)
    const isMoving = isComing || ((isShifting || isTurning) && this.way.target === 1)
    this.place()
    this.stage.onChange()
    if (!isMoving && this.way.target === 0) {
      const { onGone } = this
      this.onGone = null
      onGone?.()
    }
    return isMoving
  }

  /** The parts of the window that the paper covers now and at the end of its way. */
  get covered(): Rect[] {
    const { rect } = this.spec
    const { x, y, scaleX, scaleY } = this.at
    const [width, height] = [rect.width * scaleX, rect.height * scaleY]
    return [{ left: x - width / 2, top: y - height / 2, width, height }, ...(this.way.target === 1 ? [rect] : [])]
  }

  /** The paper stands in the room, and isn't in the hand of the reader. */
  get isStanding(): boolean {
    return this.spec.stands !== undefined
  }

  get depth(): number {
    return this.group.position.z
  }

  uncover(outlines: readonly (readonly Point[])[]) {
    const { element, rect } = this.spec
    const path = cutOut(rect, this.at, outlines)
    // The paper itself has no hole, so a click on the book in front of a card doesn't go through to the room.
    const text = element.querySelector<HTMLElement>('.catalog-text') ?? element
    // The desk cuts the paper already.
    if (text === element && this.edge !== null) return
    if (text.style.clipPath !== path) text.style.clipPath = path
  }

  readonly place = () => {
    const { rect, element, z, home, unit, tilt = 0, stands } = this.spec
    const start = home()
    const { value } = this.way
    const share = stands ? smooth(RISEN * 0.9, 1, value) : value
    const mix = (from: number, to: number) => from + (to - from) * share
    const drift = Math.round(stands?.drift() ?? 0)
    const x = mix(start.x, rect.left + rect.width / 2 + this.shiftX.value + drift)
    const scale = Math.max(0.001, mix(start.scale, 1))
    const rise = Math.min(1, value / RISEN)
    const half = rect.height / 2
    const y = stands
      ? (start.y + half * start.scale) * (1 - rise) + (rect.top + rect.height + this.shiftY.value) * rise - half * scale
      : mix(start.y, rect.top + half + this.shiftY.value)
    const angle = mix(start.angle, tilt)
    const turn = this.turn.value < 0.5 ? this.turn.value * Math.PI : (this.turn.value - 1) * Math.PI
    placeOnScreen(this.group, this.stage, x, y, mix(start.z, z), unit * scale)
    // A paper that turns over comes to the reader, so its edge doesn't touch the furniture.
    const depth = this.group.position.z + (half / unit) * this.group.scale.x * Math.abs(Math.sin(turn))
    if (turn !== 0) placeOnScreen(this.group, this.stage, x, y, depth, unit * scale)
    this.group.rotation.set(-turn, 0, -angle)
    const isStill = value === 1 && this.shiftX.value === 0 && this.shiftY.value === 0 && turn === 0 && drift === 0
    element.style.transform =
      isStill
        ? tilt === 0 ? 'none' : `rotate(${tilt.toFixed(4)}rad)`
        : `translate(${(x - rect.left - rect.width / 2).toFixed(2)}px, ${(y - rect.top - rect.height / 2).toFixed(2)}px) rotate(${angle.toFixed(4)}rad) scale(${scale.toFixed(4)}, ${(scale * Math.cos(turn)).toFixed(4)})`
    if (this.edge !== null) element.style.clipPath = cutAt((this.edge - y) / scale, rect, angle)
    element.dataset['still'] = String(isStill)
    if (isStill !== this.isStill) {
      this.isStill = isStill
      this.spec.onStill?.(isStill)
    }
    this.at = { x, y, angle, scaleX: scale, scaleY: Math.max(0.001, scale * Math.cos(turn)) }
    element.style.setProperty('--way', value.toFixed(3))
    this.spec.onWay?.(value)
    this.spec.onPlace?.(x - rect.left - rect.width / 2, y - rect.top - rect.height / 2, depth)
  }

  dispose() {
    this.stage.motor.stop(this.step)
    this.spec.dispose()
  }
}

const FAR = 5000

/** The part of a turned paper above a level line of the window. @param below from the middle of the paper to the line */
function cutAt(below: number, { width, height }: Rect, angle: number): string {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const corners = [[-FAR, below], [FAR, below], [FAR, below - 2 * FAR], [-FAR, below - 2 * FAR]] as const
  return `polygon(${corners.map(([x, y]) => `${(x * cos + y * sin + width / 2).toFixed(1)}px ${(y * cos - x * sin + height / 2).toFixed(1)}px`).join(', ')})`
}

/** Puts an object at a depth under a point of the window. @param unit CSS pixels for one unit of the object */
export function placeOnScreen(object: Object3D, stage: PaperStage, x: number, y: number, z: number, unit: number) {
  const { innerWidth: width, innerHeight: height } = window
  const point = stage.pointAt(x / width, y / height, z)
  const next = stage.pointAt((x + 100) / width, y / height, z)
  object.position.set(point.x, point.y, z)
  object.scale.setScalar(((next.x - point.x) / 100) * unit)
}
