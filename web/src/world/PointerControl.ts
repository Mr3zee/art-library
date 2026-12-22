import type { Engine, Target } from './Engine.ts'
import type { ObjectName } from './objects/Hotspot.ts'
import { PULL_MM } from './objects/LeverObject.ts'
import { CART } from './sections.ts'

/** A mouse lifts a book after this distance. */
const DRAG_PX = 6
/** A finger lifts a book after this time. A finger that moves earlier scrolls. */
const LONG_PRESS_MS = 260
/** Near the edges, the boards and the camera move under the book. */
const EDGE_PX = 48
const EDGE_SPEED_MM = 520
/** The shelves travel slowly while a book waits at the edge. */
const EDGE_PULL = 0.5
/** The duster can be dragged from its hook to a shelf. A shorter way is a click. */
const DUSTER_DRAG_PX = 40
const LINE_PX = 18
/** A longer press of the lever isn't a click. */
const CLICK_MS = 350

function leverOf(target: Target | null): 'bookcase' | 'cart' | null {
  if (target?.kind !== 'object') return null
  return target.hotspot.name === 'lever' ? 'bookcase' : target.hotspot.name === 'cart-lever' ? 'cart' : null
}

export interface PointerActions {
  /** Another object has the attention: a book in front of the reader. */
  isReading: () => boolean
  isDusterInHand: () => boolean
  isHeld: () => boolean
  open: (itemId: string) => void
  closeBook: () => void
  pickUp: (itemId: string) => void
  carryOver: (rowId: string, board: number, offsetMm: number) => void
  carryAway: () => void
  drop: () => void
  putBack: () => void
  useObject: (name: ObjectName) => void
  takeDuster: () => void
  aimDuster: (rowId: string) => void
  hangDuster: () => void
}

interface Press {
  id: number
  isTouch: boolean
  startX: number
  startY: number
  lastX: number
  lastY: number
  target: Target | null
  state: 'pressed' | 'scrolling' | 'dragging' | 'duster' | 'lever'
  startedAt: number
  /** From the pointer to the left end of the foot of the book, in millimeters. */
  gripX: number
  gripY: number
  half: number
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
  private x = 0
  private y = 0
  private width = 1
  private height = 1
  private frame = 0
  private hoveredKey = ''
  private lastHit = ''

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
    return () => {
      for (const [name, listener] of own) element.removeEventListener(name, listener as EventListener)
      for (const [name, listener] of global) window.removeEventListener(name, listener as EventListener)
      window.removeEventListener('resize', onSize)
      cancelAnimationFrame(this.frame)
      clearTimeout(this.press?.timer)
      this.engine.motor.stop(this.moveAtEdge)
      this.setCursor('')
    }
  }

  private pick(x: number, y: number): Target | null {
    return this.engine.pick(x / this.width, y / this.height)
  }

  private areaAt(x: number): 'bookcase' | 'cart' {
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
      const isTag = target?.kind === 'object' && target.hotspot.name.startsWith('tag-')
      this.engine.hover(isTag ? target : null)
      const point = this.engine.pointAt(this.x / this.width, this.y / this.height, 84)
      this.engine.duster.follow(point.x, point.y)
      this.setCursor(isTag ? 'pointer' : '')
      return
    }
    const target = this.actions.isReading() || this.actions.isHeld() ? null : this.pick(this.x, this.y)
    const key = target ? (target.kind === 'book' ? target.place.book.itemId : target.hotspot.name) : ''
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
    if (event.pointerType === 'touch' && !this.actions.isDusterInHand()) return
    if (this.isDragging) return
    this.frame ||= requestAnimationFrame(this.update)
  }

  readonly onLeave = () => {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.hoveredKey = ''
    this.engine.hover(null)
    this.setCursor('')
  }

  private readonly onDown = (event: PointerEvent) => {
    // On a Mac, a click with Control opens the menu.
    if (event.button !== 0 || event.ctrlKey || this.press || (event.target as Element).closest('.page')) return
    this.x = event.clientX
    this.y = event.clientY
    if (this.actions.isReading()) {
      this.actions.closeBook()
      return
    }
    const target = this.pick(this.x, this.y)
    if (this.actions.isDusterInHand()) {
      this.pressWithDuster(target)
      return
    }
    // The keyboard has the book in the hand. A click puts it down.
    if (this.actions.isHeld()) {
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
      startedAt: performance.now(),
      gripX: 0,
      gripY: 0,
      half: 0,
      timer: undefined,
    }
    this.press = press
    if (leverOf(target)) press.state = 'lever'
    else if (target?.kind === 'object' && target.hotspot.name === 'duster') {
      press.state = 'duster'
      this.actions.takeDuster()
      this.update()
    } else if (press.isTouch && target?.kind === 'book') {
      press.timer = setTimeout(() => {
        if (this.press === press && press.state === 'pressed') this.lift(press)
      }, LONG_PRESS_MS)
    }
  }

  /** A press selects a tag, or a shelf, or hangs the duster on its hook. */
  private pressWithDuster(target: Target | null) {
    if (target?.kind === 'object' && target.hotspot.name.startsWith('tag-')) {
      this.actions.useObject(target.hotspot.name)
      return
    }
    const point = this.engine.pointAt(this.x / this.width, this.y / this.height, 0)
    const hit = this.engine.locate(point.x, point.y)
    if (hit && hit.rowId !== CART) this.actions.aimDuster(hit.rowId)
    else this.actions.hangDuster()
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
    if (press.state === 'lever') {
      const lever = leverOf(press.target)
      if (lever) this.engine.levers[lever].hold((this.y - press.startY) / this.scale / PULL_MM)
      return
    }
    if (press.state === 'scrolling') {
      this.scrollWithFinger(press)
      return
    }
    if (press.state !== 'pressed' || Math.hypot(this.x - press.startX, this.y - press.startY) <= DRAG_PX) return
    clearTimeout(press.timer)
    if (press.isTouch) press.state = 'scrolling'
    else if (press.target?.kind === 'book') this.lift(press)
  }

  private scrollWithFinger(press: Press) {
    const isSideways = this.engine.rig.canPan && Math.abs(this.x - press.startX) > Math.abs(this.y - press.startY)
    if (isSideways) this.engine.rig.panBy((press.lastX - this.x) / this.scale)
    else this.engine.travels[this.areaAt(press.startX)].push((press.lastY - this.y) / this.scale)
    press.lastX = this.x
    press.lastY = this.y
  }

  private lift(press: Press) {
    if (press.target?.kind !== 'book') return
    const { book } = press.target.place
    const pose = this.engine.field.poseOf(book.itemId)
    if (!pose) return
    const start = this.engine.pointAt(press.startX / this.width, press.startY / this.height, 0)
    press.state = 'dragging'
    press.gripX = pose.x - start.x
    press.gripY = pose.y - start.y
    press.half = book.thicknessMm / 2
    this.lastHit = ''
    this.hoveredKey = ''
    this.engine.hover(null)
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
    const near = this.engine.pointAt(x, y, 70)
    this.engine.field.carry(near.x + press.gripX, near.y + press.gripY)
    const point = this.engine.pointAt(x, y, 0)
    const hit = this.engine.locate(point.x + press.gripX + press.half, point.y)
    // The library looks at a new place only when the pointer is really at another one.
    const key = hit ? [hit.rowId, hit.board, Math.round(hit.offsetMm / 2)].join() : 'away'
    if (key !== this.lastHit) {
      this.lastHit = key
      if (hit) this.actions.carryOver(hit.rowId, hit.board, hit.offsetMm)
      else this.actions.carryAway()
    }
    if (this.edgeSpeed().x !== 0 || this.edgeSpeed().y !== 0) this.engine.motor.start(this.moveAtEdge)
  }

  private edgeSpeed(): { x: number; y: number } {
    const { room, rig } = this.engine
    const { opening } = room
    const point = this.engine.pointAt(this.x / this.width, this.y / this.height, 0)
    const edge = EDGE_PX / this.scale
    const speedOf = (inside: number) => Math.min(1, Math.max(0, inside / edge))
    const isOverBookcase = point.x < opening.right
    const up = isOverBookcase ? speedOf(point.y - (opening.top - edge)) : 0
    const down = isOverBookcase ? speedOf(opening.bottom + edge - point.y) : 0
    const right = rig.canPan ? speedOf((this.x - (this.width - EDGE_PX)) / this.scale) : 0
    const left = rig.canPan ? speedOf((EDGE_PX - this.x) / this.scale) : 0
    return { x: right - left, y: down - up }
  }

  private readonly moveAtEdge = (seconds: number): boolean => {
    if (!this.isDragging) return false
    const speed = this.edgeSpeed()
    if (speed.x === 0 && speed.y === 0) {
      this.engine.travels.bookcase.drive(0)
      return false
    }
    const { rig, travels } = this.engine
    const [x, y] = [rig.targetX, travels.bookcase.position]
    if (speed.x !== 0) rig.panBy(speed.x * EDGE_SPEED_MM * Math.min(seconds, 0.04))
    travels.bookcase.drive(speed.y * EDGE_PULL)
    this.carry()
    // At the last board, nothing moves anymore.
    return rig.targetX !== x || travels.bookcase.position !== y
  }

  private readonly onUp = (event: PointerEvent) => {
    const { press } = this
    if (press?.id !== event.pointerId) return
    if (event.type === 'pointercancel') {
      this.cancel()
      return
    }
    if (press.state === 'dragging') {
      // The last move can still wait for its frame. The book lands where the pointer is, not where it was.
      this.x = event.clientX
      this.y = event.clientY
      this.carry()
    }
    this.end()
    if (press.state === 'dragging') this.actions.drop()
    else if (press.state === 'lever') {
      const lever = leverOf(press.target)
      if (!lever) return
      this.engine.levers[lever].release()
      const isClick = Math.abs(event.clientY - press.startY) <= DRAG_PX && performance.now() - press.startedAt < CLICK_MS
      // The upper half of the lever is the way up.
      const point = this.engine.pointAt(this.x / this.width, this.y / this.height, 0)
      if (isClick) this.engine.travels[lever].stepBy(point.y > this.engine.levers[lever].axisY ? -1 : 1)
    } else if (press.state === 'duster') {
      const isDrag = Math.hypot(event.clientX - press.startX, event.clientY - press.startY) > DUSTER_DRAG_PX
      if (isDrag) this.pressWithDuster(this.pick(this.x, this.y))
    } else if (press.state === 'pressed' && press.target && Math.hypot(event.clientX - press.startX, event.clientY - press.startY) <= DRAG_PX) {
      if (press.target.kind === 'book') this.actions.open(press.target.place.book.itemId)
      else this.actions.useObject(press.target.hotspot.name)
    }
  }

  /** Ends the press without a click. A book in the hand goes back. */
  readonly cancel = () => {
    const isDragging = this.isDragging
    const lever = this.press?.state === 'lever' ? leverOf(this.press.target) : null
    if (lever) this.engine.levers[lever].release()
    this.end()
    if (isDragging) this.actions.putBack()
  }

  private end() {
    clearTimeout(this.press?.timer)
    if (this.press?.state === 'dragging') this.engine.travels.bookcase.drive(0)
    this.press = null
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.setCursor('')
  }

  private readonly onMenu = (event: Event) => {
    // A long press with a finger also asks for the menu.
    if (this.press?.isTouch) event.preventDefault()
    else this.cancel()
  }

  private readonly onTouchMove = (event: TouchEvent) => {
    // The browser must not scroll the page under the finger.
    if (this.press && event.cancelable) event.preventDefault()
  }

  private readonly onWheel = (event: WheelEvent) => {
    if ((event.target as Element).closest('.page')) return
    // A pinch has the key Control. The browser zooms the page then.
    if (event.ctrlKey) return
    event.preventDefault()
    if (this.actions.isReading()) return
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? LINE_PX : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? this.height * 0.8 : 1
    const [x, y] = event.shiftKey && event.deltaX === 0 ? [event.deltaY, 0] : [event.deltaX, event.deltaY]
    if (this.engine.rig.canPan && Math.abs(x) > Math.abs(y)) this.engine.rig.panBy((x * unit) / this.scale)
    else this.engine.travels[this.areaAt(event.clientX)].push(y * unit * WHEEL_MM)
    if (this.isDragging) this.frame ||= requestAnimationFrame(this.carry)
  }
}
