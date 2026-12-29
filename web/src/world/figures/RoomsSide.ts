import { Box3, Group, Vector3 } from 'three'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import type { Engine, RoomCover, RoomExtra } from '../Engine.ts'
import { DESK } from '../deskPlan.ts'
import type { DeskGuest } from '../objects/DeskObject.ts'
import type { GrabPoint, Grip, Hotspot } from '../objects/RoomObject.ts'
import { BASE, FIGURE_PLACE, FIGURES, HIGHEST, nearestStop, SIGN, type FigureName } from './figurePlan.ts'
import { FigureRow } from './FigureRow.ts'
import { FiguresWay } from './FiguresWay.ts'
import { RoomFigures } from './RoomFigures.ts'
import { RoomsSign } from './RoomsSign.ts'
import { RoomShutter, shutterDepth } from './RoomShutter.ts'
import { loadWood } from './shutterPicture.ts'

/** What the app wants at the figures of the rooms. */
export interface RoomsState {
  /** The reader is at the figures, or on the way there. */
  isAtRooms: boolean
  /** The rooms with a figure, from the left to the right. */
  order: readonly FigureName[]
  /** The rooms that the reader has. */
  opened: readonly FigureName[]
  /** `true` until the reader has the first room and sees it. The figures are in the middle then, with the question. */
  isFirst: boolean
  /** A password link just set a password. */
  isPasswordSet?: boolean
}

/** What the page wants to know about the figures. */
export interface RoomsListener {
  /** The figures and the sign are at their usual place on the desk. */
  onHere: () => void
  /** The figures stand in the middle with the question. */
  onAsk: () => void
  /** The figures are at their place again after the first choice. */
  onLeft: () => void
  /** The hand gave the figures another order. */
  onOrder: (order: readonly FigureName[]) => void
}

/** A shorter move of the hand is a press, in millimeters. */
const DRAG_MM = 3

/**
 * The 3D part of the figures of the rooms on the front desk: the figures at their place at the right, the sign that leads to them, and the walk there.
 *
 * Invariant: the figures and the sign come only while nobody sees the desk. A new order that the reader sees is a motion of `FigureRow`. For the first choice (P-277), the figures come along the desk from
 * outside of the view.
 */
export class RoomsSide implements RoomExtra, DeskGuest {
  readonly group = new Group()
  readonly kind = 'mover'
  readonly canWalk = true
  readonly figures: RoomFigures
  readonly sign: RoomsSign
  readonly shutter = new RoomShutter(() => { this.engine.motor.start(this.move) }, () => { this.engine.motor.endFrame() })
  private readonly way = new FiguresWay()
  private readonly row = new FigureRow()
  /** The reader moves this figure with the keyboard, so it is the one that passes the others. */
  private chosen: FigureName | undefined
  private readonly engine: Engine
  private stops: readonly number[] = [FIGURE_PLACE.x]
  private outside: number = FIGURE_PLACE.x
  private wasAtKeeper = false
  private state: RoomsState = { isAtRooms: false, order: FIGURES, opened: FIGURES, isFirst: false }
  private isHere = false
  /** The part of the first choice that runs. The figures come when no card is in front of their place. */
  private first: 'waits' | 'comes' | 'asks' | 'leaves' | null = null
  /** No figure has the slip "Not open yet" before the reader leaves the desk with the first room. */
  private isWithoutSlips = false
  private listener: RoomsListener | null = null
  private isLoaded = false

  constructor(engine: Engine) {
    this.engine = engine
    this.group.name = 'rooms'
    this.figures = new RoomFigures(engine.materials)
    this.sign = new RoomsSign(engine.materials, this.figures.paint)
    this.group.add(this.figures.group, this.sign.group)
    this.group.visible = false
  }

  private get desk() {
    return this.engine.objects.desk
  }

  /** The desk calls `step` from now on. Returns the function that ends it. */
  join(listener: RoomsListener): () => void {
    this.listener = listener
    const leave = this.desk.addGuest(this)
    // The parts of one extra are never compared in the collision check, so the shutter is one of its own. `place` moves it with the figures.
    const removeShutter = this.engine.addExtra('shutter', { group: this.shutter.group, kind: 'mover', dispose: () => { this.shutter.dispose() } })
    this.engine.cover = this.cover
    loadWood()
    void this.engine.prepareShaders(this.shutter.group)
    this.come()
    return () => {
      leave()
      this.listener = null
      this.desk.bringLamp(0)
      this.engine.cover = null
      this.shutter.finish()
      removeShutter()
      this.engine.rig.seeTo(null)
      if (this.isNear) this.desk.walkTo(0)
    }
  }

  /** The reader is at the figures, and a move of the hand or a key goes from one to the next. */
  private get isNear(): boolean {
    return this.state.isAtRooms || this.first === 'asks'
  }

  /** During the first choice, the figures stand where a card comes up. Only its edge is there (P-293). A card that is still up goes down first, and the figures wait. */
  get holdsCards(): boolean {
    return this.first !== null && this.first !== 'waits'
  }

  /** After the first choice, the sign and the slips come while the desk is out of the view. A quick reader can ring the bell before that. */
  get isWaitingForDesk(): boolean {
    return this.listener !== null && !this.isHere && !this.state.isFirst
  }

  get isMoving(): boolean {
    return this.way.isMoving || this.row.isMoving || (this.first === 'waits' && this.desk.isTopFree)
  }

  /** Puts the things on the desk while it is below the window. */
  private come() {
    // The engine places a new thing before it gets its state.
    if (!this.listener || this.state.isFirst || (this.desk.edge !== null && !this.engine.isBeforeFirstPicture)) return
    this.arrangeAtOnce()
    if (this.first !== null) this.endFirst()
    if (this.isWithoutSlips) {
      this.isWithoutSlips = false
      this.showSlips()
    }
    if (this.isHere) return
    this.isHere = true
    this.listener.onHere()
  }

  /** Nobody sees the figures. */
  private arrangeAtOnce() {
    this.row.jump(this.state.order)
    this.figures.arrange(this.state.order)
    this.figures.place((name) => this.row.placeOf(name))
  }

  private showSlips() {
    const { isWithoutSlips, state: { opened } } = this
    this.figures.setOpen((name) => isWithoutSlips || opened.includes(name))
  }

  private endFirst() {
    this.first = null
    this.figures.strip.visible = false
    this.way.jump(FIGURE_PLACE.x)
    this.placeFigures()
    this.listener?.onLeft()
  }

  /** The figures come to a reader without a room. They go when the reader sees the first one, or signed out. */
  private changeFirst(isFirst: boolean) {
    if (isFirst) {
      this.isWithoutSlips = true
      this.first = 'waits'
      this.figures.strip.visible = true
      this.arrangeAtOnce()
      this.way.jump(this.outside)
      this.placeFigures()
    } else if (this.first !== null) {
      this.first = 'leaves'
      // After a sign-out, the desk stays in the view, and the figures go completely out of it.
      this.way.goTo(this.state.opened.length > 0 ? FIGURE_PLACE.x : this.outside)
      this.desk.walkTo(0)
    }
  }

  private placeFigures() {
    const { x } = this.way
    this.figures.setMiddle(x)
    this.desk.bringLamp(this.first === null ? 0 : Math.max(0, 1 - x / FIGURE_PLACE.x))
  }

  /**
   * The window has another size. The reader stays at the same figure, or at the nearest one.
   *
   * @param isSignAbove the sign shows above the card, and not beside it
   * @param outside the place of the figures outside of the view of a reader at the card
   */
  setStops(stops: readonly number[], isSignAbove: boolean, outside: number = FIGURE_PLACE.x) {
    this.stops = stops
    this.outside = outside
    this.sign.setPlace(isSignAbove)
    this.figures.setNarrow(stops.length > 1)
    if (this.first === 'waits') this.way.jump(outside)
    if (this.isNear) this.desk.walkTo(nearestStop(stops, this.desk.walk.wanted), true)
  }

  update(state: RoomsState) {
    const before = this.state
    this.state = state
    this.figures.sayPasswordSet(state.isPasswordSet ?? false)
    // The reader sees how the slip falls off.
    if (this.group.visible) for (const name of state.opened) if (!before.opened.includes(name)) this.figures.dropSlip(name)
    if (before.isFirst !== state.isFirst) this.changeFirst(state.isFirst)
    this.showSlips()
    this.come()
    // After the first choice, the figures keep their order until the desk is out of the view. A figure in the hand keeps the order of the hand.
    if (before.order !== state.order && this.isHere && this.first === null && this.row.held === null) this.row.arrange(state.order, this.chosen)
    this.chosen = undefined
    if (before.isAtRooms !== state.isAtRooms) this.walk(state.isAtRooms ? (this.stops[0] ?? FIGURE_PLACE.x) : 0)
    this.desk.wakeGuests()
    this.engine.motor.start(this.move)
    this.load()
  }

  /** The figures have many points, so the graphics card gets them before a motion shows them. */
  private load() {
    if (this.isLoaded || !this.listener || !this.figures.isPrinted) return
    this.isLoaded = this.engine.loadAhead(this.group)
    if (this.isLoaded && !this.group.visible) this.figures.release()
  }

  private readonly cover: RoomCover = this.createCover()

  private createCover(): RoomCover {
    const { shutter } = this
    return {
      get isShut() { return shutter.isShut },
      get isMoving() { return shutter.isMoving },
      hide: (change, onUp, { room, night }) => {
        shutter.cover(room, night, change, onUp)
        this.engine.motor.start(this.move)
      },
    }
  }

  /** The shutter and the slips that fall. */
  private readonly move = (seconds: number): boolean => {
    const isSlipFalling = this.figures.stepSlips(seconds)
    const isShutterMoving = this.shutter.step(seconds)
    this.placeShutter()
    return isSlipFalling || isShutterMoving
  }

  private placeShutter() {
    const { rig, room } = this.engine
    this.shutter.place(rig.camera, room, this.engine.deskDimAt(this.shutter.night))
    rig.seeTo(this.shutter.isShut ? shutterDepth(room) - BEHIND_MM : null)
  }

  private walk(x: number) {
    if (prefersReducedMotion()) this.engine.fade()
    this.desk.walkTo(x, this.engine.isBeforeFirstPicture)
  }

  /** Goes to the next figure. @param step 1 is to the right. Returns `false` at the last one */
  goBy(step: 1 | -1): boolean {
    const next = this.stops[this.stops.indexOf(nearestStop(this.stops, this.desk.walk.wanted)) + step]
    if (next === undefined) return false
    playSound('paper', { weight: 0.1 })
    this.walk(next)
    return true
  }

  private placeOf(name: FigureName): number {
    return this.way.target + this.row.slotOf(name)
  }

  /** Brings a figure into the view, for the keyboard and for a press on its edge. Returns `false` when it was there. */
  showFigure(name: FigureName): boolean {
    const place = this.placeOf(name)
    const stop = nearestStop(this.stops, place)
    const { wanted } = this.desk.walk
    if (!this.isNear || wanted === stop || wanted === place) return false
    this.walk(stop)
    // A window with one stop shows a part of each figure from each place, so the press was on a figure in the view.
    return this.stops.length > 1
  }

  /** Brings a figure to the middle of the view (P-287). */
  bringToMiddle(name: FigureName) {
    if (this.state.isAtRooms) this.walk(this.placeOf(name))
  }

  /** The place of the hand on the desk. The point is on the plane of the bookcase, and the figures are nearer to the reader. */
  private handAt({ x }: GrabPoint): number {
    // The camera goes a little with the desk, so the hand counts from the middle of the view.
    const { distance, x: middle } = this.engine.rig.view
    return ((x - middle) * (distance - this.desk.group.position.z)) / distance
  }

  /** The keyboard moves this figure next. The new order comes with `update`. */
  choose(name: FigureName) {
    this.chosen = name
  }

  /** The reader can change the order of the rooms that are open. A narrow window shows one figure at a time, and the hand moves the desk there (P-299). */
  private canCarry(name: FigureName): boolean {
    const { isAtRooms, opened } = this.state
    return isAtRooms && this.isHere && this.first === null && this.stops.length < 2 && opened.length > 1 && opened.includes(name)
  }

  /** The hand takes a figure to another place in the row, or presses it. */
  grabFigure(name: FigureName, start: GrabPoint, onPress: () => void): Grip {
    if (!this.canCarry(name)) return this.grab(start, onPress)
    const { row } = this
    const [from, handStart] = [row.placeOf(name).x, this.handAt(start)]
    let isDragged = false
    return {
      move: (point) => {
        const way = this.handAt(point) - handStart
        if (!isDragged && Math.abs(way) < DRAG_MM) return
        if (!isDragged) playSound('paper', { weight: 0.3 })
        isDragged = true
        row.hold(name, from + way)
        this.desk.wakeGuests()
      },
      end: () => {
        if (!isDragged) {
          onPress()
          return
        }
        row.release(this.state.opened.length)
        this.desk.wakeGuests()
        if (row.order.some((each, index) => each !== this.state.order[index])) this.listener?.onOrder(row.order)
      },
      cancel: () => {
        row.cancel()
        row.arrange(this.state.order)
        this.desk.wakeGuests()
      },
    }
  }

  /** The hand moves the desk from figure to figure. @param onPress the hand didn't move it */
  grab(start: GrabPoint, onPress: () => void): Grip {
    const { walk } = this.desk
    const from = walk.x
    const [first, last] = [this.stops[0] ?? from, this.stops.at(-1) ?? from]
    const handAt = (point: GrabPoint) => this.handAt(point)
    const handStart = handAt(start)
    let isDragged = false
    const placeAt = (point: GrabPoint) => Math.max(first, Math.min(last, from - handAt(point) + handStart))
    /** A short swipe is enough for the next figure. */
    const settle = (x: number) => {
      const side = Math.sign(x - from)
      const next = this.stops[this.stops.indexOf(nearestStop(this.stops, from)) + side]
      this.walk(next !== undefined && Math.abs(x - from) > SWIPE_MM ? next : nearestStop(this.stops, x))
    }
    return {
      move: (point) => {
        // A window that shows all figures has nothing to swipe to.
        if (!this.isNear || this.stops.length < 2 || (!isDragged && Math.abs(handAt(point) - handStart) < DRAG_MM)) return
        isDragged = true
        this.desk.walkTo(placeAt(point), true)
      },
      end: (point) => {
        if (isDragged) settle(placeAt(point))
        else onPress()
      },
      cancel: () => {
        if (isDragged) settle(walk.x)
      },
    }
  }

  readonly step = (seconds: number) => {
    // A card in the slot is in front of the place of the figures.
    if (this.first === 'waits' && this.desk.isTopFree) {
      this.first = 'comes'
      this.way.goTo(0)
      playSound('paper', { weight: 0.6 })
    }
    this.way.step(seconds)
    this.row.step(seconds, this.state.opened.length)
    this.figures.place((name) => this.row.placeOf(name))
    if (this.first === null) return
    this.placeFigures()
    if (this.way.isMoving) return
    if (this.first === 'comes') {
      this.first = 'asks'
      const [stop = 0] = this.stops
      if (stop !== 0) this.walk(stop)
      this.listener?.onAsk()
    } else if (this.first === 'leaves') this.endFirst()
  }

  readonly show = () => {
    this.group.position.copy(this.desk.group.position)
    const isInView = (this.isHere || this.first !== null) && this.desk.edge !== null
    // The sign has the picture of the figures. At the keeper's side, both are out of the view.
    const { walk } = this.desk
    const isAtKeeper = walk.x < 0 && !walk.isMoving
    if ((this.group.visible && !isInView) || (isAtKeeper && !this.wasAtKeeper)) this.figures.release()
    this.wasAtKeeper = isAtKeeper
    this.group.visible = isInView
    this.sign.group.visible = this.isHere
  }

  /** The things go along with the desk top. */
  place() {
    this.come()
    this.show()
    this.group.updateMatrixWorld()
    this.placeShutter()
  }

  print(density: number) {
    this.figures.print(density)
    this.load()
  }

  private spot(x: number, y: number, z: number, width: number, height: number, depth: number, order: number): Hotspot {
    const low = new Vector3(x, y, z).add(this.group.position)
    return { order, box: new Box3(low, low.clone().add(new Vector3(width, height, depth))) }
  }

  figureSpot(name: FigureName): Hotspot {
    return this.figureBox(name, HIGHEST, 26)
  }

  /** The dark base under a figure, for the keyboard that moves the figure. The hand takes the figure itself. */
  baseSpot(name: FigureName): Hotspot {
    return this.figureBox(name, BASE.height, 22)
  }

  private figureBox(name: FigureName, height: number, order: number): Hotspot {
    const { x, z } = this.row.placeOf(name)
    return this.spot(this.way.target + x - BASE.width / 2, 0, FIGURE_PLACE.z + BASE.back + z, BASE.width, height, BASE.front - BASE.back, order)
  }

  get cardSpot(): Hotspot {
    return this.desk.edgeSpot
  }

  /** Only the plate, because the card or the key board can stand in front of the foot. */
  get signSpot(): Hotspot {
    const { x, high } = this.sign.place
    return this.spot(x - SIGN.width / 2 - SIGN.rim, high - SIGN.rim, SIGN.z - 4, SIGN.width + 2 * SIGN.rim, SIGN.height + 2 * SIGN.rim, 12, 25)
  }

  /** The desk top with its front at the figures, for the hand that moves it. */
  get topSpot(): Hotspot {
    const half = FIGURE_PLACE.pitch * FIGURES.length
    return this.spot(this.way.target - half, DESK.drawer.bottom - 20, DESK.back, 2 * half, -DESK.drawer.bottom + 20, DESK.front - DESK.back, 21)
  }

  /** For the tests: where the figures are on the desk. */
  probe() {
    const { order } = this.row
    return { stops: this.stops, isHere: this.isHere, first: this.first, middle: this.way.x, order, places: order.map((name) => this.placeOf(name)), now: order.map((name) => this.row.placeOf(name)), isShutterDown: this.shutter.isShut, isShutterMoving: this.shutter.isMoving, strips: this.figures.stripTexts }
  }

  dispose() {
    this.engine.motor.stop(this.move)
    this.engine.rig.seeTo(null)
    this.figures.dispose()
    this.sign.dispose()
  }
}

/** The view ends so far behind the shutter. */
const BEHIND_MM = 6
/** A swipe that moves the desk so far goes on to the next figure, in millimeters. */
const SWIPE_MM = 24
