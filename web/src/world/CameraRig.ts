import { PerspectiveCamera } from 'three'
import { tokens } from '../design/design.ts'
import { nearestStop, type Framing } from './framing.ts'
import { Spring, type Motor } from './springs.ts'

const REST_MS = 170
/** A finger that waited longer has no speed anymore. */
const FINGER_MS = 80
/** The camera goes on after a flick as far as the finger would come in this time, in seconds. */
const GLIDE = 0.4

/** The tangent of a half of the angle of the lens. */
export const LENS = Math.tan((tokens['scene.lens'] * Math.PI) / 360)

/**
 * The camera of the room. It looks straight at the bookcase with a long lens. A new size of the window and a move to
 * the side are moves of the camera, so nothing in the room changes.
 */
export class CameraRig {
  /** `manual` stops React Three Fiber from changing the aspect ratio. */
  readonly camera = Object.assign(new PerspectiveCamera(tokens['scene.lens']), { manual: true })
  private readonly x = new Spring(0, 0.1, tokens['motion.camera'])
  private readonly y = new Spring(0, 0.1, tokens['motion.camera'])
  /** The height of the view in millimeters. */
  private readonly size = new Spring(0, 0.1, tokens['motion.camera'])
  private readonly motor: Motor
  private framing: Framing | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  /** The place that a new size of the window keeps in the view, until the camera goes somewhere else. */
  private kept: number | null = null
  private fingerSpeed = 0
  private fingerAt = 0
  onMove: () => void = () => undefined
  /** Called when the camera comes to rest. */
  onStill: () => void = () => undefined

  constructor(motor: Motor) {
    this.motor = motor
  }

  /** The part of the plane z = 0 in the view, in millimeters. */
  get view() {
    const height = this.size.value
    const width = height * this.camera.aspect
    return { x: this.x.value, y: this.y.value, width, height, distance: height / 2 / LENS }
  }

  /** The place of the camera after its current motion. */
  get targetX(): number {
    return this.x.target
  }

  get isStill(): boolean {
    return this.x.isAtRest && this.y.isAtRest && this.size.isAtRest
  }

  get canPan(): boolean {
    return (this.framing?.stops.length ?? 0) > 1
  }

  frame(framing: Framing) {
    const isFirst = !this.framing
    const before = this.framing
    this.framing = framing
    this.camera.aspect = framing.width / framing.height
    // The user stays at the same furniture.
    const x = this.kept !== null ? nearestStop(framing, this.kept) : before && before.stops.length > 1 && framing.stops.length === before.stops.length
      ? (framing.stops[before.stops.indexOf(nearestStop(before, this.x.target))] ?? this.x.target)
      : nearestStop(framing, isFirst ? 0 : this.x.target)
    const height = framing.height / framing.scale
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
    this.apply()
    const isMoving = isPanning || isRising || isZooming
    if (!isMoving) this.onStill()
    return isMoving
  }

  private apply() {
    const { x, y, distance } = this.view
    this.camera.near = distance * 0.35
    this.camera.far = distance + 900
    this.camera.position.set(x, y, distance)
    this.camera.updateProjectionMatrix()
    this.camera.updateMatrixWorld()
    this.onMove()
  }

  dispose() {
    clearTimeout(this.timer)
    this.motor.stop(this.step)
  }
}
