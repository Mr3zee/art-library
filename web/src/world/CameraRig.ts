import { PerspectiveCamera } from 'three'
import { tokens } from '../design/design.ts'
import { nearestStop, type Framing } from './framing.ts'
import { SoftSpring, Spring, type Motor } from './springs.ts'
import { viewOnWay, type View } from './ways.ts'

/** A place of the camera near a thing on the wall. The camera doesn't turn: it is above the thing, and the shift of its lens looks down. */
export interface NearLook {
  /** The middle of the view on the plane z = 0. */
  x: number
  y: number
  /** The height of the view there, in millimeters. */
  height: number
  rise: number
  shift: number
}

/** How the camera looks at the desk, or at the library. */
interface DeskLook {
  isDesk: boolean
  rise: number
  lift: number
  shift: number
  back: number
}

const REST_MS = 170
/** A finger that waited longer has no speed anymore. */
const FINGER_MS = 80
/** The camera goes on after a flick as far as the finger would come in this time, in seconds. */
const GLIDE = 0.4

/** The tangent of a half of the angle of the lens. */
export const LENS = Math.tan((tokens['scene.lens'] * Math.PI) / 360)

/** The way to a near thing and back: a short spring follows a target that goes there in the time of `take`, in milliseconds. */
const NEAR = { spring: { duration: 0.4, bounce: 0 }, take: 900 }

/** A part of the place of the camera. It follows the reader at once, and it starts softly on the way to a near thing and back. */
class CameraSpring extends SoftSpring {
  constructor(precision: number) {
    super(0, precision, tokens['motion.camera'], NEAR.take)
  }

  override aim(target: number) {
    this.configure(tokens['motion.camera'])
    super.aim(target)
    this.takeAtOnce()
  }

  /** The whole view changes on this way, so the target moves too, and the eye can follow. */
  goSoftly(target: number) {
    this.configure(NEAR.spring)
    super.aim(target)
  }
}

/**
 * The camera of the room. It looks straight at the bookcase with a long lens. A new size of the window and a move to
 * the side are moves of the camera, so nothing in the room changes.
 */
export class CameraRig {
  /** `manual` stops React Three Fiber from changing the aspect ratio. */
  readonly camera = Object.assign(new PerspectiveCamera(tokens['scene.lens']), { manual: true })
  private readonly x = new CameraSpring(0.1)
  private readonly y = new CameraSpring(0.1)
  /** The height of the view in millimeters. */
  private readonly size = new CameraSpring(0.1)
  /** How far the camera is above its place in front of the bookcase, for a look at the desk. */
  private readonly rise = new CameraSpring(0.1)
  /** The shift of the lens down, in halves of the window. It shows a lower part of the room without a turn of the camera. */
  private readonly shift = new CameraSpring(0.0004)
  /** How far the reader leans back from the desk, in millimeters. The desk goes away, and the library stays. */
  private readonly back = new Spring(0, 0.1, tokens['motion.camera'])
  /** How far the desk comes up from its place below the window. */
  private readonly lift = new Spring(0, 0.1, tokens['motion.camera'])
  /** From 0 at the library to 1 at the desk. It has the motion of the camera, so the room gets dark while the desk comes up. */
  private readonly atDesk = new Spring(0, 0.001, tokens['motion.camera'])
  /** The reader looks at the desk, so the camera doesn't move to the side. */
  private isHeld = false
  /** The camera is near a thing on the wall, or on its way there. The framing waits for the way back. */
  private near: NearLook | null = null
  private readonly motor: Motor
  private framing: Framing | null = null
  private stopBefore = 0
  /** The height of the near view until the end of the way back, and 0 without one. */
  private nearHeight = 0
  /** The reader wants to look at the desk, and the camera first ends its way back from the wall. */
  private next: DeskLook | null = null
  /** The reader wants to look at the desk again, and it first goes completely out of the view. */
  private nextAfterDesk: { look: DeskLook; isGone: () => boolean } | null = null
  /** The reader wants to go near to a thing on the wall, and the desk first goes down. */
  private nextNear: NearLook | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  /** The camera goes from one room to the next one. All springs have the values for the new room already. */
  private way: { from: View; time: number; seconds: number; onEnd: () => void } | null = null
  /** The place that a new size of the window keeps in the view, until the camera goes somewhere else. */
  private kept: number | null = null
  private fingerSpeed = 0
  private fingerAt = 0
  /** The reader walked along the desk, so the camera stands this far beside its stop, in millimeters. */
  private aside = 0
  /** The depth of the farthest thing that the reader sees, or `null` for the whole room. */
  private farthest: number | null = null
  /** Where the wall ends at the left. */
  private leftEnd = -Infinity
  onMove: () => void = () => undefined
  /** Called when the camera comes to rest. */
  onStill: () => void = () => undefined

  constructor(motor: Motor) {
    this.motor = motor
  }

  /** The part of the plane z = 0 in the view, in millimeters. */
  get view() {
    const { x, y, height } = this.pose
    const width = height * this.camera.aspect
    // The view doesn't go beyond the end of the wall.
    const aside = Math.max(this.aside, Math.min(0, this.leftEnd + width / 2 - x))
    return { x: x + aside, y, width, height, distance: height / 2 / LENS }
  }

  private get pose(): View {
    const { way, x, y, size } = this
    if (!way) return { x: x.value, y: y.value, height: size.value }
    return viewOnWay(way.time, way.from, { x: x.target, y: y.target, height: size.target }, this.camera.aspect, LENS)
  }

  /** The place of the camera after its current motion. */
  get targetX(): number {
    return this.x.target
  }

  get stops(): readonly number[] {
    return this.framing?.stops ?? []
  }

  get isStill(): boolean {
    return !this.way && this.x.isAtRest && this.y.isAtRest && this.size.isAtRest && this.rise.isAtRest && this.shift.isAtRest && this.back.isAtRest && this.lift.isAtRest && this.atDesk.isAtRest
  }

  /** How far the desk is behind its usual place in front of the camera. */
  get leanedBack(): number {
    return this.back.value
  }

  /** The part of the way to the desk that is over. It stays 1 in each view at the desk. */
  get deskShare(): number {
    return Math.max(0, Math.min(1, this.atDesk.value))
  }

  get deskLift(): number {
    return this.lift.value
  }

  /** The camera stands at the last stop of this side, or goes there. */
  isAtEnd(side: 'left' | 'right'): boolean {
    const end = this.framing?.stops.at(side === 'left' ? 0 : -1)
    return end !== undefined && Math.abs(this.x.target - end) < 1
  }

  get canPan(): boolean {
    return !this.isHeld && !this.way && (this.framing?.stops.length ?? 0) > 1
  }

  /** @param leftEnd where the wall ends at the left */
  frame(framing: Framing, leftEnd: number) {
    this.leftEnd = leftEnd
    const isFirst = !this.framing
    const before = this.framing
    this.framing = framing
    this.camera.aspect = framing.width / framing.height
    // The user stays at the same furniture.
    const x = this.kept !== null ? nearestStop(framing, this.kept) : before && before.stops.length > 1 && framing.stops.length === before.stops.length
      ? (framing.stops[before.stops.indexOf(nearestStop(before, this.x.target))] ?? this.x.target)
      : nearestStop(framing, isFirst ? 0 : this.x.target)
    const height = framing.height / framing.scale
    if (this.near) {
      // The way back goes to the new framing, see `goNear`.
      this.apply()
      return
    }
    if (isFirst) {
      this.x.jump(x)
      this.y.jump(framing.y)
      this.size.jump(height)
    } else {
      this.x.aim(x)
      this.y.aim(framing.y)
      this.size.aim(height)
      this.motor.start(this.step)
    }
    this.apply()
  }

  /**
   * Looks at the desk, or at the library again. The desk is in front of the camera at each usual place. From a near view, the camera goes back first.
   *
   * @param isInstant the room isn't visible yet, or the window has a new size
   */
  look(look: DeskLook, isInstant: boolean) {
    const { isDesk, rise, lift, shift, back } = look
    this.nextAfterDesk = null
    if (!this.isAtUsualPlace) {
      this.next = isDesk ? look : null
      if (isDesk) this.goNear(null)
      return
    }
    clearTimeout(this.timer)
    this.isHeld = isDesk
    const x = this.framing ? nearestStop(this.framing, this.x.target) : this.x.target
    for (const [spring, value] of [[this.x, x], [this.rise, rise], [this.lift, lift], [this.shift, shift], [this.back, back], [this.atDesk, Number(isDesk)]] as const) {
      // A new size moves the camera to the side as it does without the desk.
      if (isInstant && spring !== this.x) spring.jump(value)
      else spring.aim(value)
    }
    if (isInstant) this.apply()
    this.motor.start(this.step)
  }

  /** The desk is on its way down, or it goes down first and comes up again after that. */
  get isLeavingDesk(): boolean {
    return this.atDesk.target === 0
  }

  /** Looks at the desk after it went out of the view. @param isGone nothing of the desk is in the view */
  lookAfterDesk(look: DeskLook, isGone: () => boolean) {
    this.nextAfterDesk = { look, isGone }
    this.isHeld = true
    this.motor.start(this.step)
  }

  /** Goes near to a thing on the wall, or back to the place where the camera was. A desk that is still in the view goes down first. */
  goNear(near: NearLook | null) {
    clearTimeout(this.timer)
    const { framing } = this
    this.nextNear = near && this.isAtUsualPlace && !this.isDeskDown ? near : null
    if (!framing || this.nextNear || (!near && !this.near)) return
    // The stop stays the target of `nearestStop` for the way back.
    if (near && !this.near) this.stopBefore = this.x.target
    this.near = near
    this.isHeld = near !== null
    if (near) this.nearHeight = near.height
    const { x, y, height, rise, shift } = near ?? { x: nearestStop(framing, this.stopBefore), y: framing.y, height: framing.height / framing.scale, rise: 0, shift: 0 }
    for (const [spring, value] of [[this.x, x], [this.y, y], [this.size, height], [this.rise, rise], [this.shift, shift]] as const) spring.goSoftly(value)
    this.motor.start(this.step)
  }

  /** The camera is near a thing on the wall, or on its way there or back. */
  get isNear(): boolean {
    return this.near !== null || (this.framing !== null && this.size.value < (this.framing.height / this.framing.scale) * 0.98)
  }

  /**
   * The camera looks at the library or at the desk from the place of the reader. It isn't there during a near view, and on the way to it and back.
   * The place of the desk is only right at the usual place.
   */
  get isAtUsualPlace(): boolean {
    return this.nearHeight === 0
  }

  private get isDeskDown(): boolean {
    return [this.rise, this.lift, this.shift, this.back, this.atDesk].every(({ isAtRest, value }) => isAtRest && value === 0)
  }

  /** From 0 at the usual place to 1 near the thing on the wall. */
  get nearShare(): number {
    if (!this.framing || this.nearHeight === 0) return 0
    const height = this.framing.height / this.framing.scale
    return Math.max(0, Math.min(1, (height - this.size.value) / (height - this.nearHeight)))
  }

  /** Goes a little to the side of the stop, at most to the end of the wall. */
  stepAside(distance: number) {
    this.aside = distance
    this.apply()
  }

  /**
   * Stands at the start of a way to the place where the camera is now in the new room. `go` starts the motion.
   *
   * @param from the view of the last room, in the measures of the new one
   */
  startWay(from: View) {
    clearTimeout(this.timer)
    for (const spring of [this.x, this.y, this.size]) spring.jump(spring.target)
    this.way = { from, time: 0, seconds: 1, onEnd: () => undefined }
    this.apply()
  }

  /** Goes the whole way, also when the window gets another size. The tab can sleep in between, and the way goes on after it. */
  go(seconds: number, onEnd: () => void) {
    if (!this.way) return
    Object.assign(this.way, { seconds, onEnd })
    this.motor.start(this.stepWay)
  }

  /** Calls `draw` with the camera at a later place of the way. The camera then stands at the start again. */
  lookAhead(time: number, draw: () => void) {
    if (!this.way) return
    for (const each of [time, 0]) {
      this.way.time = each
      this.apply()
      if (each === time) draw()
    }
  }

  /** From 0 to 1 on the way to the next room, or `null`. */
  get wayTime(): number | null {
    return this.way?.time ?? null
  }

  private readonly stepWay = (seconds: number): boolean => {
    const { way } = this
    if (!way) return false
    way.time = Math.min(1, way.time + seconds / way.seconds)
    if (way.time === 1) this.way = null
    this.apply()
    if (this.way) return true
    way.onEnd()
    this.onStill()
    return false
  }

  /** The graphics card doesn't draw what is behind this depth. Its shadows are still there. @param farthest `null`: the reader sees the whole room */
  seeTo(farthest: number | null) {
    if (this.farthest === farthest) return
    this.farthest = farthest
    this.apply()
  }

  /** The camera is at its stop at once. */
  endPan() {
    this.x.jump(this.x.target)
    this.apply()
  }

  panBy(distance: number) {
    this.kept = null
    if (!this.framing || !this.canPan) return
    const { stops } = this.framing
    this.x.aim(Math.max(stops[0] ?? 0, Math.min(stops.at(-1) ?? 0, this.x.target + distance)))
    this.motor.start(this.step)
    clearTimeout(this.timer)
    this.timer = setTimeout(this.settle, REST_MS)
  }

  /** A finger moves the camera and holds it. */
  follow(distance: number) {
    this.kept = null
    if (!this.framing || !this.canPan) return
    const { stops } = this.framing
    clearTimeout(this.timer)
    const now = performance.now()
    const x = Math.max(stops[0] ?? 0, Math.min(stops.at(-1) ?? 0, this.x.value + distance))
    this.fingerSpeed = now > this.fingerAt ? (x - this.x.value) / ((now - this.fingerAt) / 1000) : this.fingerSpeed
    this.fingerAt = now
    this.x.jump(x)
    this.motor.start(this.step)
  }

  /** The finger lets the camera go. A flick goes on to the next stop. */
  release() {
    if (!this.framing) return
    const speed = performance.now() - this.fingerAt < FINGER_MS ? this.fingerSpeed : 0
    this.x.aim(nearestStop(this.framing, this.x.value + speed * GLIDE))
    this.motor.start(this.step)
  }

  /** Moves the camera when a place isn't in the view. */
  reveal(left: number, right: number) {
    this.kept = null
    if (!this.framing || !this.canPan) return
    clearTimeout(this.timer)
    const half = this.framing.width / this.framing.scale / 2
    if (left >= this.x.target - half && right <= this.x.target + half) return
    this.x.aim(nearestStop(this.framing, (left + right) / 2))
    this.motor.start(this.step)
  }

  /** Moves the camera to the stop of a place, also when the place is in the view already. */
  goTo(x: number) {
    this.kept = x
    if (!this.framing || !this.canPan) return
    clearTimeout(this.timer)
    this.x.aim(nearestStop(this.framing, x))
    this.motor.start(this.step)
  }

  private readonly settle = () => {
    if (!this.framing) return
    this.x.aim(nearestStop(this.framing, this.x.target))
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const isPanning = this.x.step(seconds)
    const isRising = this.y.step(seconds)
    const isZooming = this.size.step(seconds)
    const isRisen = this.rise.step(seconds)
    const isShifting = this.shift.step(seconds)
    const isLeaning = [this.back.step(seconds), this.lift.step(seconds), this.atDesk.step(seconds)].includes(true)
    const isMoving = isPanning || isRising || isZooming || isRisen || isShifting || isLeaning
    // The way back is over.
    if (!isMoving && !this.near) this.nearHeight = 0
    this.apply()
    if (this.nextAfterDesk?.isGone()) {
      this.look(this.nextAfterDesk.look, false)
      return true
    }
    if (isMoving) return true
    const { next, nextNear } = this
    this.next = null
    if (this.isAtUsualPlace && (next ?? nextNear)) {
      if (next) this.look(next, false)
      else this.goNear(nextNear)
      return true
    }
    this.onStill()
    return false
  }

  private apply() {
    const { x, y, distance } = this.view
    // The open drawer of the desk is the nearest thing.
    this.camera.near = distance * 0.12
    this.camera.far = this.farthest === null ? distance + 900 : distance - this.farthest
    this.camera.position.set(x, y + this.rise.value, distance)
    this.camera.updateProjectionMatrix()
    if (this.shift.value !== 0) {
      this.camera.projectionMatrix.elements[9] = this.shift.value
      this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert()
    }
    this.camera.updateMatrixWorld()
    this.onMove()
  }

  dispose() {
    clearTimeout(this.timer)
    this.motor.stop(this.step)
    this.motor.stop(this.stepWay)
  }
}
