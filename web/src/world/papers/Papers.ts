import { Group, type Object3D } from 'three'
import { tokens } from '../../design/design.ts'
import type { Materials } from '../materials/materials.ts'
import { Spring, type Motor } from '../springs.ts'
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
  /** Called with the distance from the rest in CSS pixels and with the depth, for a tool that stands on the paper. */
  onPlace?: (x: number, y: number, z: number) => void
  /** Called with the part of the way, from 0 at the home to 1 in front of the reader. */
  onWay?: (value: number) => void
  dispose: () => void
}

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
  /** The distance to a new place in the same window, for example when the book beside the slip closes. */
  private readonly shiftX = new Spring(0, 0.1, tokens['motion.paper'])
  private readonly shiftY = new Spring(0, 0.1, tokens['motion.paper'])
  private edge: number | null = null
  private window = { width: window.innerWidth, height: window.innerHeight }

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
    // A paper that goes away doesn't swing back over its home.
    const isComing = this.way.step(seconds) && !(this.way.target === 0 && this.way.value <= 0.002)
    if (!isComing) this.way.jump(this.way.target)
    const isShifting = [this.shiftX.step(seconds), this.shiftY.step(seconds)].includes(true)
    const isMoving = isComing || (isShifting && this.way.target === 1)
    this.place()
    this.stage.onChange()
    if (!isMoving && this.way.target === 0) {
      const { onGone } = this
      this.onGone = null
      onGone?.()
    }
    return isMoving
  }

  readonly place = () => {
    const { rect, element, z, home, unit } = this.spec
    const start = home()
    const { value } = this.way
    const mix = (from: number, to: number) => from + (to - from) * value
    const x = mix(start.x, rect.left + rect.width / 2 + this.shiftX.value)
    const y = mix(start.y, rect.top + rect.height / 2 + this.shiftY.value)
    const scale = Math.max(0.001, mix(start.scale, 1))
    const angle = start.angle * (1 - value)
    const depth = mix(start.z, z)
    placeOnScreen(this.group, this.stage, x, y, depth, unit * scale)
    this.group.rotation.z = -angle
    const isStill = value === 1 && this.shiftX.value === 0 && this.shiftY.value === 0
    element.style.transform =
      isStill
        ? 'none'
        : `translate(${(x - rect.left - rect.width / 2).toFixed(2)}px, ${(y - rect.top - rect.height / 2).toFixed(2)}px) rotate(${angle.toFixed(4)}rad) scale(${scale.toFixed(4)})`
    element.style.clipPath = this.edge === null ? 'none' : cutAt((this.edge - y) / scale, rect, angle)
    element.dataset['still'] = String(isStill)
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
