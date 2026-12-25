import { Group, type Object3D } from 'three'
import { tokens } from '../../design/design.ts'
import { setNear, type SharedMaterials } from '../materials/materials.ts'
import { Spring, type Motor } from '../springs.ts'
import { smooth } from '../books/pose.ts'
import { cutOut, outlineOf, type Placement, type Point } from './cutOut.ts'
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
  /** The paper lies down on its way home until it looks so high, in parts of its height. So a high card goes into low slits. */
  flat?: number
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
  /** The way of the drawer on the window since the paper came, for a paper that lies on a standing one. */
  drift?: () => { x: number; y: number }
  /** The paper stands in a drawer: first its lower edge comes up out of it, and then the paper comes to the reader. */
  stands?: {
    /** The drawer is open far enough. */
    canRise: () => boolean
    /** How far the drawer is from the place that `rect` expects, in CSS pixels. The camera can move to the side. */
    drift: () => { x: number; y: number }
  }
  /** How far the paper is on its way across the window and in the depth, for a home between the furniture. Without it, both go together. */
  route?: (value: number) => { across: number; deep: number }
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
  materials: SharedMaterials
  /** A point of the room at the depth `z` under a point of the window from 0 to 1. */
  pointAt: (x: number, y: number, z: number) => { x: number; y: number }
  onChange: () => void
}

/** A paper behind this depth is where the books move: an index card at the doors, or a label in front of the reader. */
const LOW_Z = 200
/** Such a paper goes to this depth when books move behind it. It is in front of all lanes and behind the slip. */
const NEAR_Z = 1115
/** The thread of an index card goes so far below the card, in its units. */
export const THREAD = 10
/** The cards of one drawer keep their distances. */
const GROUP_MM = 50

/**
 * The papers and the tools in front of the reader. All of them have their place on the window, so a paper of the 3D scene
 * and the DOM text on it take the same numbers. The text rides on its paper: each frame of a motion moves both.
 */
export class Papers {
  readonly group = new Group()
  readonly stage: PaperStage
  private readonly papers = new Set<Paper>()
  /**
   * From 0 for the cards at the doors to 1 for the cards in front of all lanes. Their place on the window stays the same.
   * The cards and the books take turns: a card moves only when nothing else is in front of the shelves, and nothing starts
   * there before the cards are away.
   */
  private readonly near = new Spring(0, 0.002, { ...tokens['motion.shelf'], duration: tokens['motion.fade'] / 1000 })
  /** Nothing is in front of the shelves. */
  isFrontFree: () => boolean = () => true
  /** Something waits for the front. */
  isFrontWanted: () => boolean = () => false
  /** The back edge of the front desk on the window, or `null` when the desk isn't in the view. */
  private edge: number | null = null

  constructor(stage: PaperStage) {
    this.stage = stage
  }

  private get cards(): Paper[] {
    return [...this.papers].filter(({ isLow }) => isLow)
  }

  /** A card stands in front of the doors, or it is on its way from its drawer or back. */
  get hasCard(): boolean {
    return this.cards.length > 0
  }

  /** A card can't go to its place or back into its drawer yet. */
  get isWaiting(): boolean {
    return this.cards.some(({ isWaiting }) => isWaiting)
  }

  /** Brings the cards in front of the lanes. @returns `true` when no card is in the way of the books */
  makeWay(): boolean {
    const { cards } = this
    if (cards.some(({ isOut, isWaiting }) => !isOut && !isWaiting)) return false
    // A card that waits in its drawer is behind the books. If the books waited for it, the two would wait for each other.
    if (cards.every(({ isInDrawer }) => isInDrawer)) return this.near.isAtRest
    if (this.near.target === 1) return this.near.isAtRest
    // The cards are on their way back to the doors, and one of them goes into its drawer next.
    if (this.isWaiting && this.isFrontFree()) return false
    this.near.aim(1)
    this.stage.motor.start(this.step)
    return false
  }

  /** Brings the cards back to the doors after the last motion there. */
  check() {
    if (this.near.target === 0 || !this.near.isAtRest || !this.isFrontFree() || (this.isFrontWanted() && !this.isWaiting)) return
    this.near.aim(0)
    this.stage.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const isMoving = this.near.step(seconds)
    setNear(this.stage.materials, tokens, this.near.value)
    this.place()
    this.stage.onChange()
    return isMoving
  }

  private readonly row: CardRow = {
    shift: () => this.near.value,
    canTravel: () => this.near.value === 0 && this.near.isAtRest && this.isFrontFree(),
  }

  /** The desk is in front of the papers of the room, so it hides their words too. */
  cutBelow(edge: number | null) {
    if (this.edge === edge) return
    this.edge = edge
    for (const paper of this.papers) paper.cutBelow(edge)
  }

  add(spec: PaperSpec): Paper {
    const paper = new Paper(spec, this.stage, this.row)
    this.papers.add(paper)
    this.group.add(paper.group)
    paper.cutBelow(this.edge)
    return paper
  }

  remove(paper: Paper) {
    if (!this.papers.delete(paper)) return
    this.group.remove(paper.group)
    paper.dispose()
    if (!this.hasCard) {
      this.near.jump(0)
      setNear(this.stage.materials, tokens, 0)
    }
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
    this.stage.motor.stop(this.step)
    for (const paper of [...this.papers]) this.remove(paper)
  }
}

/** What the cards of the catalog have in common. */
interface CardRow {
  /** From 0 at the doors to 1 in front of the lanes. */
  shift: () => number
  /** A card can come out of its drawer or go back. */
  canTravel: () => boolean
}

export class Paper {
  readonly group = new Group()
  private readonly spec: PaperSpec
  private readonly stage: PaperStage
  private readonly row: CardRow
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

  constructor(spec: PaperSpec, stage: PaperStage, row: CardRow) {
    this.row = row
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
    if (this.isWaiting || (this.way.target === 1 && this.way.value === 0 && this.spec.stands?.canRise() === false)) {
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

  /** The edge of the paper on the window, now. */
  get outline(): Point[] {
    const { rect } = this.spec
    const { x, y, angle, scaleX, scaleY } = this.at
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
    return outlineOf([[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([across = 0, down = 0]) => {
      const [dx, dy] = [(across * rect.width * scaleX) / 2, (down * rect.height * scaleY) / 2]
      return { x: x + dx * cos - dy * sin, y: y + dx * sin + dy * cos }
    }))
  }

  /** The paper stands in the room, and isn't in the hand of the reader. */
  get isStanding(): boolean {
    return this.spec.stands !== undefined
  }

  /** The paper is in front of the doors and behind the lanes of the books. */
  get isLow(): boolean {
    return this.spec.z < LOW_Z
  }

  /** The paper is at its place in front of the reader. */
  get isOut(): boolean {
    return this.way.target === 1 && this.way.value === 1 && this.way.isAtRest
  }

  /** The paper hasn't left the place where it comes from. */
  get isInDrawer(): boolean {
    return this.way.value === 0 && this.way.velocity === 0
  }

  /** The card must stay where it is until the books are past it. */
  get isWaiting(): boolean {
    return this.isLow && !this.way.isAtRest && this.way.velocity === 0 && this.way.value === 1 - this.way.target && !this.row.canTravel()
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
    const { rect, element, z, home, unit, tilt = 0, stands, route, drift: follow = stands?.drift } = this.spec
    const start = home()
    const { value } = this.way
    const { across: share, deep } = route?.(value) ?? { across: stands ? smooth(RISEN * 0.9, 1, value) : value, deep: null }
    const depthShare = deep ?? share
    const mix = (from: number, to: number) => from + (to - from) * share
    const { x: aside, y: down } = follow?.() ?? { x: 0, y: 0 }
    const [drift, sink] = [Math.round(aside), Math.round(down)]
    const x = mix(start.x, rect.left + rect.width / 2 + this.shiftX.value + drift)
    const scale = Math.max(0.001, mix(start.scale, 1))
    const rise = Math.min(1, value / RISEN)
    const half = rect.height / 2
    const y = stands
      ? (start.y + half * start.scale) * (1 - rise) + (rect.top + rect.height + this.shiftY.value + sink) * rise - half * scale
      : mix(start.y, rect.top + half + this.shiftY.value + sink)
    const angle = mix(start.angle, tilt)
    const turn = this.turn.value < 0.5 ? this.turn.value * Math.PI : (this.turn.value - 1) * Math.PI
    const high = Math.cos(turn) * Math.max(0.01, mix(start.flat ?? 1, 1))
    placeOnScreen(this.group, this.stage, x, y, start.z + (z - start.z) * depthShare + (this.isLow ? this.row.shift() * (NEAR_Z - Math.floor(z / GROUP_MM) * GROUP_MM) : 0), unit * scale)
    // A paper that turns over comes to the reader, so its edge and the thread of a card don't touch the things behind it.
    const depth = this.group.position.z + (half / unit + (stands ? THREAD : 0)) * this.group.scale.x * Math.abs(Math.sin(turn))
    if (turn !== 0) placeOnScreen(this.group, this.stage, x, y, depth, unit * scale)
    this.group.scale.y *= Math.max(0.01, mix(start.flat ?? 1, 1))
    this.group.rotation.set(-turn, 0, -angle)
    const isStill = value === 1 && this.shiftX.value === 0 && this.shiftY.value === 0 && turn === 0 && drift === 0 && sink === 0
    element.style.transform =
      isStill
        ? tilt === 0 ? 'none' : `rotate(${tilt.toFixed(4)}rad)`
        : `translate(${(x - rect.left - rect.width / 2).toFixed(2)}px, ${(y - rect.top - rect.height / 2).toFixed(2)}px) rotate(${angle.toFixed(4)}rad) scale(${scale.toFixed(4)}, ${(scale * high).toFixed(4)})`
    if (this.edge !== null) element.style.clipPath = cutAt((this.edge - y) / scale, rect, angle)
    element.dataset['still'] = String(isStill)
    if (isStill !== this.isStill) {
      this.isStill = isStill
      this.spec.onStill?.(isStill)
    }
    this.at = { x, y, angle, scaleX: scale, scaleY: Math.max(0.001, scale * high) }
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
