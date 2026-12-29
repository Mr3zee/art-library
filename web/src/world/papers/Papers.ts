import { Group, type Object3D } from 'three'
import { tokens } from '../../design/design.ts'
import { setNear, type SharedMaterials } from '../materials/materials.ts'
import { SoftSpring, Spring, type Motor } from '../springs.ts'
import { smooth } from '../books/pose.ts'
import { LENS } from '../CameraRig.ts'
import { cutOut, outlineOf, type Placement, type Point } from './cutOut.ts'
import type { Rect } from './rect.ts'
import { LOW_Z } from '../depths.ts'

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
  /** Something else moves at this place. A paper that wants to come isn't in the room until the place is free. */
  isBusy?: boolean
  /** The paper lies down on its way home until it looks so high, in parts of its height. So a high sheet goes into a low envelope. */
  flat?: number
  /** The paper goes so much higher at a depth, in millimeters, until it goes across the window. So it passes over the things in front of its home. */
  over?: (z: number) => number
  /**
   * The paper is in a pocket or in slits, and only this upper part of its height is out of them. `x` and `y` are the middle of this part. The paper
   * first slides up out of the pocket, and then it comes to the reader.
   */
  peek?: number
  /** The paper stands behind other things, and a hand draws it out over them. */
  behind?: {
    /**
     * The place of the paper on its way. `tilt` is the angle of its upper edge toward the reader, in radians.
     *
     * @param to the middle of the paper in front of the reader, on the window
     */
    way: (value: number, to: { x: number; y: number }) => { x: number; y: number; z: number; scale: number; tilt: number }
    /** Below this height, the 3D paper isn't drawn. A thing in front of it hides this edge. */
    end: number
  }
}

export interface PaperSpec {
  /** The text on the paper. Its CSS gives it the place of `rect`. */
  element: HTMLElement
  rect: Rect
  z: number
  /** The depth in front of the reader now, for a paper on a thing that the reader took from the desk. It takes the place of `z`, and the desk hides nothing of it. */
  depth?: () => number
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
  /** Something stands on it, so it doesn't lean back on its way. */
  isLevel?: boolean
  /** It lies on a thing that moves next, for example on the cover of a book that closes, so it has no soft start on its way home. */
  leavesAtOnce?: boolean
  /** Called with the distance from the rest in CSS pixels and with the depth, for a tool that stands on the paper. */
  onPlace?: (x: number, y: number, z: number, angle: number) => void
  /** Shows only the upper part of the 3D paper, because the rest is still in its pocket. @param share from 0 to 1 */
  onPeek?: (share: number) => void
  /** Called with the part of the way, from 0 at the home to 1 in front of the reader. */
  onWay?: (value: number) => void
  /** Called when the paper comes to rest in front of the reader, and when it moves again. */
  onStill?: (isStill: boolean) => void
  dispose: () => void
}

/** The part of the way after which the lower edge of a paper is above its drawer. */
const RISEN = 0.4
/** The part of the way after which a paper is out of its pocket. */
const SLID = 0.5
/** On its way, the upper edge of a paper leans back by this angle, in radians. So the reader sees that it is a sheet and not a picture that grows. */
const LEAN = 0.2
/** A paper of the same size for the whole way: nearly all of its way is in the depth, so it looks larger by the same factor in each moment. */
const nearer = (value: number, from: number) => (value >= 1 || Math.abs(1 - from) < 0.02 ? value : (from ** (1 - value) - from) / (1 - from))
const TURN = { duration: tokens['motion.turn'] / 1000, bounce: 0 }

/** What the papers need from the engine. */
export interface PaperStage {
  motor: Motor
  materials: SharedMaterials
  /** A point of the room at the depth `z` under a point of the window from 0 to 1. */
  pointAt: (x: number, y: number, z: number) => { x: number; y: number }
  onChange: () => void
}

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
  /** A paper goes back behind the things of the room, and it isn't at its place there yet. */
  get isPassing(): boolean {
    return [...this.papers].some((paper) => paper.isPassing)
  }

  /** A paper came from behind the things of the room, and it isn't gone. */
  get hasPaperFromBehind(): boolean {
    return [...this.papers].some((paper) => paper.isFromBehind)
  }

  /** Papers are behind the things of the room, so the things hide their words. */
  get hasPaperBehind(): boolean {
    return [...this.papers].some((paper) => paper.isBehind)
  }

  /** Things in the crate can hide the words of a paper. */
  get hasWordsBehind(): boolean {
    return this.hasPaperBehind || [...this.papers].some((paper) => paper.isOverCrate)
  }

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
  private readonly way = new SoftSpring(0, 0.0006, tokens['motion.paper'], tokens['motion.paper-take'])
  private onGone: (() => void) | null = null
  /** A half turn of the paper, from 0 to 1. The other side is in front from the middle on. */
  private readonly turn = new Spring(0, 0.002, TURN)
  private onSide: (() => void) | null = null
  private onTurned: (() => void) | null = null
  /** The distance to a new place in the same window, for example when the book beside the slip closes. */
  private readonly shiftX = new SoftSpring(0, 0.1, tokens['motion.paper'], tokens['motion.paper-take'])
  private readonly shiftY = new SoftSpring(0, 0.1, tokens['motion.paper'], tokens['motion.paper-take'])
  private edge: number | null = null
  private isStill = false
  private isInPocket = false
  /** It stands behind other things of the room when it is at its home. */
  isFromBehind = false
  /** It goes over the things in the crate and down behind them, see `ScreenPose.over`. */
  isOverCrate = false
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

  /** A paper from behind other things has a longer way: up over them, and then to the reader. */
  private setPace() {
    this.way.setTake(tokens[this.isFromBehind ? 'motion.drawn-take' : 'motion.paper-take'])
  }

  open() {
    this.onGone = null
    this.way.aim(1)
    this.place()
    this.setPace()
    this.stage.motor.start(this.step)
  }

  /** @param onGone the paper is at its home, and the caller can remove it */
  close(onGone: () => void) {
    this.onGone = onGone
    this.setPace()
    this.way.aim(0)
    if (this.spec.leavesAtOnce) this.way.takeAtOnce()
    this.stage.motor.start(this.step)
  }

  /**
   * Turns the paper over.
   *
   * @param onSide the paper shows only its edge now, so the text can change
   * @param onTurned the other side lies in front of the reader
   */
  turnOver(onSide: () => void, onTurned?: () => void) {
    this.onTurned = onTurned ?? null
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
    if (this.isWaiting || (this.way.target === 1 && this.way.value === 0 && (this.spec.stands?.canRise() === false || this.isExpected))) {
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
    if (!isTurning) {
      this.turn.jump(0)
      const { onTurned } = this
      this.onTurned = null
      onTurned?.()
    }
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

  /** Something moves at its home, so the paper comes later, see `ScreenPose.isBusy`. */
  private get isExpected(): boolean {
    return this.way.target === 1 && this.way.value === 0 && this.spec.home().isBusy === true
  }

  /** The card must stay where it is until the books are past it. */
  get isWaiting(): boolean {
    return this.isLow && !this.way.isAtRest && this.way.velocity === 0 && this.way.value === 1 - this.way.target && !this.row.canTravel()
  }

  get depth(): number {
    return this.group.position.z
  }

  /** The paper is on its way from behind other things or back. */
  get isBehind(): boolean {
    return this.isFromBehind && (this.way.value < 1 || this.way.target === 0)
  }

  /** The paper goes back behind other things. These things must stay until it is gone, because it slides down close to them. */
  get isPassing(): boolean {
    return this.isFromBehind && this.way.target === 0
  }

  uncover(outlines: readonly (readonly Point[])[]) {
    const { element, rect } = this.spec
    const path = cutOut(rect, this.at, outlines)
    // The paper itself has no hole, so a click on the book in front of a card doesn't go through to the room.
    const text = element.querySelector<HTMLElement>('.catalog-text') ?? element
    // The desk or the pocket cuts the paper already.
    if (text === element && (this.edge !== null || this.isInPocket)) return
    if (text.style.clipPath !== path) text.style.clipPath = path
  }

  readonly place = () => {
    const { rect, element, z: still, depth: live, home, unit, tilt = 0, stands, route, isLevel = false, drift: follow = stands?.drift } = this.spec
    const z = live?.() ?? still
    const start = home()
    const { value } = this.way
    const { peek, behind } = start
    const isExpected = this.isExpected
    this.group.visible = !isExpected
    element.style.visibility = isExpected ? 'hidden' : ''
    this.isFromBehind = behind !== undefined && !isExpected
    this.isOverCrate = start.over !== undefined && value < 1
    const isSliding = peek !== undefined && value < SLID
    const { across, deep } = route?.(value) ?? { across: stands ? smooth(RISEN * 0.9, 1, value) : peek === undefined ? value : isSliding ? 0 : value >= 1 ? value : smooth(SLID, 1, value), deep: null }
    const share = nearer(across, start.scale)
    const depthShare = deep ?? share
    const mix = (from: number, to: number) => from + (to - from) * share
    const { x: aside, y: down } = follow?.() ?? { x: 0, y: 0 }
    const [drift, sink] = [Math.round(aside), Math.round(down)]
    const to = { x: rect.left + rect.width / 2 + this.shiftX.value + drift, y: rect.top + rect.height / 2 + this.shiftY.value + sink }
    const drawn = behind?.way(value, to)
    const x = drawn?.x ?? mix(start.x, to.x)
    const scale = drawn?.scale ?? Math.max(0.001, mix(start.scale, 1))
    const rise = Math.min(1, value / RISEN)
    const half = rect.height / 2
    /** The part of the paper that is out of its pocket. */
    const shown = peek === undefined ? 1 : peek + (1 - peek) * smooth(0, SLID, value)
    // The mouth of the pocket stays where it is.
    const startY = peek === undefined ? start.y : start.y + half * start.scale * (1 + peek - 2 * shown)
    const paperZ = (drawn?.z ?? start.z + (z - start.z) * depthShare) + (this.isLow ? this.row.shift() * (NEAR_Z - Math.floor(z / GROUP_MM) * GROUP_MM) : 0)
    const higher = start.over ? start.over(paperZ) * Math.max(0, 1 - across) * pixelsAt(this.stage, paperZ) : 0
    const y = drawn ? drawn.y : stands
      ? (start.y + half * start.scale) * (1 - rise) + (rect.top + rect.height + this.shiftY.value + sink) * rise - half * scale
      : mix(startY, to.y) - higher
    const angle = mix(start.angle, tilt)
    // Exactly 0 at both ends, because the paper is still only without a turn. The cards of a drawer stand close together, so they come up straight.
    const lean = !isLevel && !stands && !drawn && across > 0 && across < 1 ? LEAN * Math.sin(Math.PI * across) : 0
    const turn = (this.turn.value < 0.5 ? this.turn.value * Math.PI : (this.turn.value - 1) * Math.PI) + lean - (drawn?.tilt ?? 0)
    const flat = Math.max(0.01, mix(start.flat ?? 1, 1))
    const high = Math.cos(turn) * flat
    placeOnScreen(this.group, this.stage, x, y, paperZ, unit * scale)
    // A paper that turns over comes to the reader, so its edge and the thread of a card don't touch the things behind it.
    const depth = this.group.position.z + (drawn ? 0 : 1) * (half / unit + (stands ? THREAD : 0)) * this.group.scale.x * Math.abs(Math.sin(turn))
    if (turn !== 0) placeOnScreen(this.group, this.stage, x, y, depth, unit * scale)
    this.group.scale.y *= flat
    this.spec.onPeek?.(behind ? Math.max(0.01, Math.min(1, (behind.end - y) / (rect.height * scale * high) + 0.5)) : shown)
    this.group.rotation.set(-turn, 0, -angle)
    const isStill = value === 1 && this.shiftX.value === 0 && this.shiftY.value === 0 && turn === 0 && drift === 0 && sink === 0
    element.style.transform =
      isStill
        ? tilt === 0 ? 'none' : `rotate(${tilt.toFixed(4)}rad)`
        : turn === 0
          ? `translate(${(x - rect.left - rect.width / 2).toFixed(2)}px, ${(y - rect.top - half).toFixed(2)}px) rotate(${angle.toFixed(4)}rad) scale(${scale.toFixed(4)}, ${(scale * flat).toFixed(4)})`
          : inPerspective(x, y, rect, turn, angle, scale, flat)
    // The desk hides the words below its edge, and a pocket hides the ones below its mouth.
    const mouth = shown < 1 ? y + half * scale * (2 * shown - 1) : Infinity
    const end = Math.min(this.spec.depth ? Infinity : (this.edge ?? Infinity), mouth)
    if (end < Infinity) element.style.clipPath = cutAt((end - y) / scale, rect, angle)
    else if (this.isInPocket) element.style.clipPath = ''
    this.isInPocket = shown < 1
    element.dataset['still'] = String(isStill)
    if (isStill !== this.isStill) {
      this.isStill = isStill
      this.spec.onStill?.(isStill)
    }
    this.at = { x, y: y - half * scale * (1 - shown), angle, scaleX: scale, scaleY: Math.max(0.001, scale * high * shown) }
    element.style.setProperty('--way', value.toFixed(3))
    this.spec.onWay?.(value)
    this.spec.onPlace?.(x - rect.left - rect.width / 2, y - rect.top - rect.height / 2, depth, angle)
  }

  dispose() {
    this.stage.motor.stop(this.step)
    this.spec.dispose()
  }
}

/** The same lens as the one of the camera, so the words stay on a paper that leans back or turns over. */
function inPerspective(x: number, y: number, { left, top, width, height }: Rect, turn: number, angle: number, scale: number, flat: number): string {
  const { innerWidth, innerHeight } = window
  const [middleX, middleY] = [innerWidth / 2, innerHeight / 2]
  const px = (value: number) => `${value.toFixed(2)}px`
  return `translate(${px(middleX - left - width / 2)}, ${px(middleY - top - height / 2)}) perspective(${px(innerHeight / 2 / LENS)}) translate(${px(x - middleX)}, ${px(y - middleY)}) rotateX(${turn.toFixed(4)}rad) rotate(${angle.toFixed(4)}rad) scale(${scale.toFixed(4)}, ${(scale * flat).toFixed(4)})`
}

const FAR = 5000

/** The part of a turned paper above a level line of the window. @param below from the middle of the paper to the line */
function cutAt(below: number, { width, height }: Rect, angle: number): string {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const corners = [[-FAR, below], [FAR, below], [FAR, below - 2 * FAR], [-FAR, below - 2 * FAR]] as const
  return `polygon(${corners.map(([x, y]) => `${(x * cos + y * sin + width / 2).toFixed(1)}px ${(y * cos - x * sin + height / 2).toFixed(1)}px`).join(', ')})`
}

/** CSS pixels for one millimeter at a depth. */
const pixelsAt = ({ pointAt }: PaperStage, z: number) => 1 / ((pointAt(1, 0, z).x - pointAt(0, 0, z).x) / window.innerWidth)

/** Puts an object at a depth under a point of the window. @param unit CSS pixels for one unit of the object */
export function placeOnScreen(object: Object3D, stage: PaperStage, x: number, y: number, z: number, unit: number) {
  const { innerWidth: width, innerHeight: height } = window
  const point = stage.pointAt(x / width, y / height, z)
  const next = stage.pointAt((x + 100) / width, y / height, z)
  object.position.set(point.x, point.y, z)
  object.scale.setScalar(((next.x - point.x) / 100) * unit)
}
