import type { Engine, Target } from './Engine.ts'
import type { Area } from './books/Actor.ts'
import type { ButtonItem, GrabPoint, Grip, Item } from './objects/RoomObject.ts'
import type { Side } from './ways.ts'

/** A mouse lifts a book after this distance. */
const DRAG_PX = 6
/** A finger lifts a book after this time. A finger that moves earlier scrolls. */
const LONG_PRESS_MS = 260
/** Near the edges, the boards and the camera move under the book. */
const EDGE_PX = 48
const EDGE_SPEED_MM = 520
/** The shelves travel slowly while a book waits at the edge. */
const EDGE_PULL = 0.5
/** A book that starts at the edge moves the boards only after the hand goes this much further to the edge. */
const EDGE_START_PX = 14
const LINE_PX = 18
/** A shorter way of the finger isn't a decision for the next room. */
const SWIPE_PX = 60
/** A longer press of an object that the hand can pull isn't a click. */
const CLICK_MS = 350

export interface PointerActions {
  /** Another object has the attention: a book in front of the reader. */
  isReading: () => boolean
  isDusterInHand: () => boolean
  isHeld: () => boolean
  /** The held book has a place to land. A book from the crate whose shelf is gone has none until the reader chooses it. */
  hasTarget: () => boolean
  /** The reader looks at the front desk. The room behind it doesn't react. */
  isAtDesk: () => boolean
  leaveDesk: () => void
  open: (itemId: string) => void
  closeBook: () => void
  /** A click on the furniture or the wall, where nothing has an own action. */
  leave: () => void
  pickUp: (itemId: string) => void
  carryOver: (rowId: string, board: number, offsetMm: number) => void
  carryAway: () => void
  drop: () => void
  /** A right click or a second finger turns an item to its next position. */
  turn: (itemId: string) => void
  /** The crate has space for this book, or the book is from there. */
  fits: (itemId: string) => boolean
  /** The held book goes into the crate. */
  give: (itemId: string) => void
  putBack: () => void
  /** The duster goes from the hand to a shelf, or back to its hook. */
  putDuster: (point: GrabPoint) => void
  /** A finger went far enough over the free wall, the floor, or a sign, so the reader goes to the room beside this one. */
  go: (side: Side) => void
  /** The finger starts to move there. */
  prepare: (side: Side) => void
}

interface Press {
  id: number
  isTouch: boolean
  startX: number
  startY: number
  lastX: number
  lastY: number
  target: Target | null
  /** `dragging` is a book in the hand, `panning` is a finger that moves the camera, `holding` is a grip, `leaving` is a finger that pulls the next room in, and `turning` is one that stays on a book for the second finger. */
  state: 'pressed' | 'scrolling' | 'panning' | 'dragging' | 'holding' | 'leaving' | 'turning'
  /** The press started at a place where a finger can pull the next room in: the free wall, the floor, or a sign to a room. */
  canLeave: boolean
  /** The furniture under the start of the press. */
  area: Area
  grip: Grip | null
  startedAt: number
  /** From the pointer to the left end of the foot of the book, in millimeters. */
  gripX: number
  gripY: number
  half: number
  /** How deep in the zone at the edge the book was at its start, from 0 to 1. */
  edgeAtStart: { x: number; y: number }
  timer: ReturnType<typeof setTimeout> | undefined
}

/**
 * Millimeters of a shelf for one pixel of the wheel. A notch of a wheel has the same pixels in each window, so it is one
 * step in each window too.
 */
const WHEEL_MM = 1.05

/** Turns the pointer into the actions of the room. A move costs one ray for each frame, and it draws nothing by itself. */
export class PointerControl {
  private readonly engine: Engine
  private readonly actions: PointerActions
  private press: Press | null = null
  /** A second finger that came to the first one on a book. */
  private second: { id: number; x: number; y: number; at: number } | null = null
  private x = 0
  private y = 0
  private width = 1
  private height = 1
  private frame = 0
  /** A mouse is over the canvas. A finger has no place after it left. */
  private hasHover = false
  private hoveredKey = ''
  private lastHit = ''
  private isOverCrate = false
  /** The mouse is over the text of the open book or over a paper, and not over the room. */
  private isOverPaper = false

  constructor(engine: Engine, actions: PointerActions) {
    this.engine = engine
    this.actions = actions
  }

  get isDragging(): boolean {
    return this.press?.state === 'dragging'
  }

  attach(element: HTMLElement): () => void {
    const own = [
      ['pointermove', this.onMove],
      ['pointerdown', this.onDown],
      ['pointerleave', this.onLeave],
      ['wheel', this.onWheel],
    ] as const
    // The release can be outside of the window.
    const global = [
      ['pointermove', this.onDrag],
      ['pointerup', this.onUp],
      ['pointercancel', this.onUp],
      ['blur', this.cancel],
      ['contextmenu', this.onMenu],
      ['touchmove', this.onTouchMove],
    ] as const
    for (const [name, listener] of own) element.addEventListener(name, listener as EventListener, { passive: false })
    for (const [name, listener] of global) window.addEventListener(name, listener as EventListener, { passive: false })
    const onSize = () => {
      this.width = window.innerWidth
      this.height = window.innerHeight
    }
    onSize()
    window.addEventListener('resize', onSize)
    const { engine } = this
    engine.onShift = () => {
      if (this.isDragging) this.frame ||= requestAnimationFrame(this.carry)
    }
    engine.onStill = () => {
      // Another book is under the pointer now.
      if (this.hasHover && !this.press) this.frame ||= requestAnimationFrame(this.update)
    }
    return () => {
      // The room goes away, for example when the graphics card stops. No book stays in the hand.
      this.hasHover = false
      this.cancel()
      engine.onShift = engine.onStill = () => undefined
      for (const [name, listener] of own) element.removeEventListener(name, listener as EventListener)
      for (const [name, listener] of global) window.removeEventListener(name, listener as EventListener)
      window.removeEventListener('resize', onSize)
      engine.motor.stop(this.panAtEdge)
    }
  }

  private pick(x: number, y: number): Target | null {
    return this.engine.pick(x / this.width, y / this.height)
  }

  private pickHere(): Target | null {
    const target = this.pick(this.x, this.y)
    return this.actions.isAtDesk() && target?.kind === 'book' ? null : target
  }

  /** The point of the room at the depth `z` under the pointer. */
  private pointAt(z: number): GrabPoint {
    return this.engine.pointAt(this.x / this.width, this.y / this.height, z)
  }

  /** The point under the pointer on the plane of the thing that the hand holds. */
  private gripPoint(item: Item | null): GrabPoint {
    return this.pointAt(item?.role === 'slider' ? item.depth ?? 0 : 0)
  }

  /** The point under the pointer on the plane where the boards there stand. */
  private get boardPoint(): GrabPoint {
    return this.pointAt(this.engine.depthOf(this.areaAt(this.x)))
  }

  private areaAt(x: number): Area {
    const { room } = this.engine
    return this.engine.pointAt(x / this.width, 0.5, 0).x > (room.bookcase.right + room.cart.left) / 2 ? 'cart' : 'bookcase'
  }

  private get scale(): number {
    return this.height / this.engine.rig.view.height
  }

  /** One ray for each frame in which the pointer moved. */
  private readonly update = () => {
    this.frame = 0
    if (this.actions.isDusterInHand()) {
      const target = this.pick(this.x, this.y)
      const isTag = target?.kind === 'item' && isForDuster(target.item)
      this.engine.hover(isTag ? target : null)
      const point = this.pointAt(84)
      this.engine.objects.duster.follow(point.x, point.y)
      this.setCursor(isTag ? 'pointer' : '')
      return
    }
    if (this.actions.isReading()) {
      // A press on any place of the room puts the book back. Its own place shows where it goes.
      this.engine.markGap(!this.isOverPaper && this.engine.isOverGap(this.x / this.width, this.y / this.height))
      this.setCursor('pointer')
      return
    }
    const target = this.actions.isHeld() ? null : this.pickHere()
    const key = target ? (target.kind === 'book' ? target.place.book.itemId : target.item.name) : ''
    if (key === this.hoveredKey) return
    this.hoveredKey = key
    this.engine.hover(target)
    this.setCursor(target ? 'pointer' : '')
  }

  /** On the canvas only. On the page, all the thousands of elements of the mirror would inherit it and get new styles. */
  private setCursor(cursor: string) {
    const { style } = this.engine.renderer.domElement
    if (style.cursor !== cursor) style.cursor = cursor
  }

  private readonly onMove = (event: PointerEvent) => {
    this.x = event.clientX
    this.y = event.clientY
    this.hasHover = event.pointerType !== 'touch'
    if (event.pointerType === 'touch' && !this.actions.isDusterInHand()) return
    if (this.isDragging) return
    this.isOverPaper = isOnPaper(event)
    this.frame ||= requestAnimationFrame(this.update)
  }

  readonly onLeave = () => {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.hasHover = false
    this.dropHover()
    this.setCursor('')
  }

  private dropHover() {
    this.hoveredKey = ''
    this.engine.hover(null)
    this.engine.markGap(false)
  }

  private readonly onDown = (event: PointerEvent) => {
    if (this.press?.isTouch && event.pointerType === 'touch') {
      this.addFinger(this.press, event)
      return
    }
    // On a Mac, a click with Control opens the menu.
    if (event.button !== 0 || event.ctrlKey || this.press || isOnPaper(event)) return
    this.x = event.clientX
    this.y = event.clientY
    if (this.actions.isReading()) {
      this.actions.closeBook()
      return
    }
    const target = this.pickHere()
    if (this.actions.isAtDesk() && !target) {
      this.actions.leaveDesk()
      return
    }
    if (this.actions.isDusterInHand()) {
      if (target?.kind === 'item' && isForDuster(target.item)) target.item.use()
      else this.actions.putDuster(this.pointAt(0))
      return
    }
    // The keyboard has the book in the hand. A click puts it down, and it chooses the place of a book without one.
    if (this.actions.isHeld()) {
      const point = this.boardPoint
      const hit = this.actions.hasTarget() ? null : this.engine.locate(point.x, point.y)
      if (hit) this.actions.carryOver(hit.rowId, hit.board, hit.offsetMm)
      this.actions.drop()
      return
    }
    const press: Press = {
      id: event.pointerId,
      isTouch: event.pointerType === 'touch',
      startX: this.x,
      startY: this.y,
      lastX: this.x,
      lastY: this.y,
      target,
      state: 'pressed',
      canLeave: target ? target.kind === 'item' && target.item.role === 'button' && target.item.isWay === true : this.engine.isFreeAt(this.x / this.width, this.y / this.height),
      area: this.areaAt(this.x),
      grip: null,
      startedAt: event.timeStamp,
      gripX: 0,
      gripY: 0,
      half: 0,
      edgeAtStart: { x: 0, y: 0 },
      timer: undefined,
    }
    this.press = press
    const isLongPress = press.isTouch && target?.kind === 'item' && target.item.role !== 'slider' && target.item.needsLongPress === true
    if (target?.kind === 'item' && target.item.grab && !isLongPress) {
      press.state = 'holding'
      press.grip = target.item.grab(this.gripPoint(target.item))
      return
    }
    if (!press.isTouch) return
    // A finger on moving shelves stops them.
    const travel = this.engine.travels[press.area]
    if (travel.isMoving) {
      press.state = 'scrolling'
      travel.follow(0)
    } else if (target?.kind === 'book' || isLongPress) {
      press.timer = setTimeout(() => {
        if (this.press !== press || press.state !== 'pressed') return
        if (isLongPress) this.pickUp(press)
        else this.lift(press)
      }, LONG_PRESS_MS)
    }
  }

  /** The first finger holds a book. A tap of the second one turns it, and the first one doesn't lift or open the book then. */
  private addFinger(press: Press, { pointerId, clientX, clientY, timeStamp }: PointerEvent) {
    if (press.target?.kind !== 'book' || !['pressed', 'turning', 'dragging'].includes(press.state)) return
    if (press.state === 'pressed') {
      clearTimeout(press.timer)
      press.state = 'turning'
    }
    this.second = { id: pointerId, x: clientX, y: clientY, at: timeStamp }
  }

  private endSecond({ type, clientX, clientY, timeStamp }: PointerEvent) {
    const { second, press } = this
    this.second = null
    if (!second || press?.target?.kind !== 'book' || type === 'pointercancel') return
    if (timeStamp - second.at < CLICK_MS && Math.hypot(clientX - second.x, clientY - second.y) <= DRAG_PX) this.actions.turn(press.target.place.book.itemId)
  }

  private readonly onDrag = (event: PointerEvent) => {
    const { press } = this
    if (press?.id !== event.pointerId) return
    // The release was outside of the window.
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      this.cancel()
      return
    }
    this.x = event.clientX
    this.y = event.clientY
    if (press.state === 'dragging') {
      this.frame ||= requestAnimationFrame(this.carry)
      return
    }
    if (press.state === 'holding') {
      press.grip?.move?.(this.gripPoint(press.target?.kind === 'item' ? press.target.item : null))
      return
    }
    if (press.state === 'scrolling' || press.state === 'panning') {
      this.scrollWithFinger(press)
      return
    }
    if (press.state === 'turning' || Math.hypot(this.x - press.startX, this.y - press.startY) <= DRAG_PX || this.actions.isAtDesk()) return
    clearTimeout(press.timer)
    if (press.isTouch) {
      const isSideways = Math.abs(this.x - press.startX) > Math.abs(this.y - press.startY)
      const side = this.x < press.startX ? 'right' : 'left'
      if (isSideways && press.canLeave && this.isAtEnd(side)) {
        press.state = 'leaving'
        this.actions.prepare(side)
        return
      }
      press.state = isSideways && this.engine.rig.canPan ? 'panning' : 'scrolling'
      this.scrollWithFinger(press)
    } else if (press.target?.kind === 'book') this.lift(press)
  }

  /** The camera is at the last bay of this side, and the finger can only mean the next room. */
  private isAtEnd(side: Side): boolean {
    const { ways, rig } = this.engine
    return ways[side] !== null && (!rig.canPan || rig.isAtEnd(side))
  }

  private pickUp(press: Press) {
    if (press.target?.kind !== 'item' || !press.target.item.grab) return
    press.state = 'holding'
    press.grip = press.target.item.grab(this.gripPoint(press.target.item))
    press.grip.onLift?.()
  }

  /** The room stays under the finger. */
  private scrollWithFinger(press: Press) {
    if (press.state === 'panning') this.engine.rig.follow((press.lastX - this.x) / this.scale)
    else this.engine.travels[press.area].follow((press.lastY - this.y) / this.scale)
    press.lastX = this.x
    press.lastY = this.y
  }

  private lift(press: Press) {
    if (press.target?.kind !== 'book') return
    const { book } = press.target.place
    const pose = this.engine.field.poseOf(book.itemId)
    if (!pose) return
    const start = this.engine.pointAt(press.startX / this.width, press.startY / this.height, this.engine.field.ledgeOf(press.target.place).z)
    press.state = 'dragging'
    press.gripX = pose.x - start.x
    press.gripY = pose.y - start.y
    press.half = this.engine.field.sizeOf(book).thickness / 2
    press.edgeAtStart = this.depthAtEdge()
    // A look for the book under the pointer can still wait for its frame.
    cancelAnimationFrame(this.frame)
    this.lastHit = ''
    this.dropHover()
    this.setCursor('grabbing')
    this.actions.pickUp(book.itemId)
    this.carry()
  }

  /** Moves the book with the pointer, and tells the library where it would land. */
  private readonly carry = () => {
    this.frame = 0
    const { press } = this
    if (press?.state !== 'dragging') return
    const [x, y] = [this.x / this.width, this.y / this.height]
    const { crate } = this.engine.objects
    const held = press.target?.kind === 'book' ? press.target.place.book : null
    this.isOverCrate = held !== null && this.engine.isOverCrate(x, y)
    crate.setReady(this.isOverCrate)
    crate.refuse(held && this.isOverCrate && !this.actions.fits(held.itemId) ? held : null)
    if (held && this.isOverCrate) {
      const place = crate.above(held)
      this.engine.field.carry(place.x, place.y)
      if (this.lastHit !== 'away') this.actions.carryAway()
      this.lastHit = 'away'
      this.driveAtEdge(0)
      return
    }
    const near = this.engine.pointAt(x, y, this.engine.field.handDepth)
    this.engine.field.carry(near.x + press.gripX, near.y + press.gripY)
    const point = this.boardPoint
    const hit = this.engine.locate(point.x + press.gripX + press.half, point.y)
    // The library looks at a new place only when the pointer is really at another one.
    const key = hit ? [hit.rowId, hit.board, Math.round(hit.offsetMm / 2)].join() : 'away'
    if (key !== this.lastHit) {
      this.lastHit = key
      if (hit) this.actions.carryOver(hit.rowId, hit.board, hit.offsetMm)
      else this.actions.carryAway()
    }
    const speed = this.edgeSpeed()
    this.driveAtEdge(speed.y)
    if (speed.x !== 0) this.engine.motor.start(this.panAtEdge)
  }

  /** How far the pointer is in the zone at an edge, from -1 to 1. */
  private depthAtEdge(): { x: number; y: number } {
    const { room, rig, cart } = this.engine
    const { top, bottom } = this.areaAt(this.x) === 'cart' ? cart : room.opening
    const point = this.boardPoint
    const edge = EDGE_PX / this.scale
    const depthOf = (inside: number) => Math.min(1, Math.max(0, inside / edge))
    return {
      x: rig.canPan ? depthOf((this.x - (this.width - EDGE_PX)) / this.scale) - depthOf((EDGE_PX - this.x) / this.scale) : 0,
      y: depthOf(bottom + edge - point.y) - depthOf(point.y - (top - edge)),
    }
  }

  private edgeSpeed(): { x: number; y: number } {
    const { press } = this
    const depth = this.depthAtEdge()
    if (!press) return depth
    const start = press.edgeAtStart
    for (const axis of ['x', 'y'] as const) {
      // A book from the edge of a board doesn't move the boards at once.
      if (depth[axis] * start[axis] <= 0) start[axis] = 0
      else if (Math.abs(depth[axis]) > Math.abs(start[axis]) + EDGE_START_PX / EDGE_PX) start[axis] = 0
      if (start[axis] !== 0) depth[axis] = 0
    }
    return depth
  }

  /** The boards under the pointer travel. The other ones, and all of them with a speed of 0, go on to a whole shelf. */
  private driveAtEdge(speed: number) {
    const { travels } = this.engine
    const area = this.areaAt(this.x)
    travels[area].drive(speed * EDGE_PULL)
    travels[area === 'cart' ? 'bookcase' : 'cart'].drive(0)
  }

  /** The camera goes on while the pointer waits at the edge of a narrow window. The boards do this by themselves. */
  private readonly panAtEdge = (seconds: number): boolean => {
    if (!this.isDragging) return false
    const { rig } = this.engine
    const x = rig.targetX
    rig.panBy(this.edgeSpeed().x * EDGE_SPEED_MM * Math.min(seconds, 0.04))
    return rig.targetX !== x
  }

  private readonly onUp = (event: PointerEvent) => {
    const { press } = this
    if (this.second?.id === event.pointerId) this.endSecond(event)
    if (press?.id !== event.pointerId) return
    if (event.type === 'pointercancel') {
      this.cancel()
      return
    }
    this.x = event.clientX
    this.y = event.clientY
    // The last move can still wait for its frame. The book lands where the pointer is, not where it was.
    if (press.state === 'dragging') this.carry()
    const given = this.isOverCrate && press.state === 'dragging' && press.target?.kind === 'book' ? press.target.place.book.itemId : null
    this.end()
    const way = event.clientX - press.startX
    if (press.state === 'leaving') {
      if (Math.abs(way) >= SWIPE_PX) this.actions.go(way < 0 ? 'right' : 'left')
      return
    }
    const isStill = Math.hypot(event.clientX - press.startX, event.clientY - press.startY) <= DRAG_PX
    if (given !== null) this.actions.give(given)
    else if (press.state === 'dragging') this.actions.drop()
    // The times of the events, not of these calls: a long frame between them must not make a click longer.
    else if (press.state === 'holding') press.grip?.end(this.gripPoint(press.target?.kind === 'item' ? press.target.item : null), isStill && event.timeStamp - press.startedAt < CLICK_MS)
    else if (press.state === 'pressed' && isStill) {
      if (!press.target) this.actions.leave()
      else if (press.target.kind === 'book') this.actions.open(press.target.place.book.itemId)
      else if (press.target.item.role !== 'slider') press.target.item.use()
    }
  }

  /** Ends the press without a click. A book in the hand goes back. */
  readonly cancel = () => {
    const { isDragging } = this
    this.press?.grip?.cancel?.()
    this.end()
    if (isDragging) this.actions.putBack()
  }

  private end() {
    const { press } = this
    clearTimeout(press?.timer)
    const { travels, rig } = this.engine
    if (press?.state === 'dragging') for (const travel of Object.values(travels)) travel.drive(0)
    else if (press?.state === 'scrolling') travels[press.area].release()
    else if (press?.state === 'panning') rig.release()
    this.press = this.second = null
    this.isOverCrate = false
    this.engine.objects.crate.setReady(false)
    this.engine.objects.crate.refuse(null)
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.setCursor('')
    if (!this.hasHover || press?.state === 'dragging') return
    // The pointer is still over an object, so it gets its cursor back.
    this.hoveredKey = ''
    this.frame = requestAnimationFrame(this.update)
  }

  /** A right click, on a Mac also a click with Control. The menu of the browser opens beside the books only. */
  private readonly onMenu = (event: MouseEvent) => {
    // A long press with a finger also asks for the menu.
    if (this.press?.isTouch) {
      event.preventDefault()
      return
    }
    const itemId = this.itemToTurn(event)
    if (itemId === null) {
      this.cancel()
      return
    }
    event.preventDefault()
    this.actions.turn(itemId)
  }

  private itemToTurn(event: MouseEvent): string | null {
    const { press, actions } = this
    if (press) return press.state === 'dragging' && press.target?.kind === 'book' ? press.target.place.book.itemId : null
    // The key for the menu asks at an element of the mirror.
    const isElsewhere = isOnPaper(event) || (event.target instanceof Element && event.target.closest('.mirror') !== null)
    if (isElsewhere || actions.isReading() || actions.isAtDesk() || actions.isDusterInHand() || actions.isHeld()) return null
    const target = this.pick(event.clientX, event.clientY)
    return target?.kind === 'book' ? target.place.book.itemId : null
  }

  private readonly onTouchMove = (event: TouchEvent) => {
    // The browser must not scroll the page under the finger.
    if (this.press && event.cancelable) event.preventDefault()
  }

  private readonly onWheel = (event: WheelEvent) => {
    if (isOnPaper(event)) return
    // A pinch has the key Control. The browser zooms the page then.
    if (event.ctrlKey) return
    event.preventDefault()
    // A book in the hand of the keyboard stays in front of its place in the view, so the boards wait until it is there.
    if (this.actions.isReading() || this.actions.isAtDesk() || (this.actions.isHeld() && this.actions.hasTarget() && !this.isDragging)) return
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? LINE_PX : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? this.height * 0.8 : 1
    const [x, y] = event.shiftKey && event.deltaX === 0 ? [event.deltaY, 0] : [event.deltaX, event.deltaY]
    if (this.engine.rig.canPan && Math.abs(x) > Math.abs(y)) this.engine.rig.panBy((x * unit) / this.scale)
    else this.engine.travels[this.areaAt(event.clientX)].push(y * unit * WHEEL_MM)
  }
}

/** The open book and the papers have their own controls. */
function isOnPaper({ target }: Event): boolean {
  return target instanceof Element && target.closest('.page, [data-layer]') !== null
}

function isForDuster(item: Item): item is ButtonItem {
  return item.role === 'button' && item.isForDuster === true
}
