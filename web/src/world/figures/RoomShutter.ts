import { BufferAttribute, DataTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Vector3, type PerspectiveCamera } from 'three'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import { FOLDS, liftOf } from '../first/curtain.ts'
import { shutterOf } from '../first/looks.ts'
import { VEIL_Z } from '../depths.ts'
import { SOLID } from '../solidMarks.ts'
import type { Room } from '../room.ts'
import { ShutterRun } from './ShutterRun.ts'
import { paintShutter } from './shutterPicture.ts'

/** The free air between the shutter and the thing of the room that comes nearest to the reader. */
const AIR_MM = 30

/**
 * The place of the shutter: in front of everything that the plan of the room has, also of a wheel that turns, and of the shade that makes the room dark. The shutter has
 * its own share of this darkness, so the shade must not make it dark a second time. The desk is far in front of it.
 */
export function shutterDepth({ wheel, lift }: Pick<Room, 'wheel' | 'lift'>): number {
  const wheelFront = wheel.axle.z + Math.max(wheel.radius + wheel.board.depth / 2, wheel.rim)
  return Math.max(VEIL_Z, wheelFront, lift.counter.front + lift.over) + AIR_MM
}

/**
 * The shutter of the room behind the desk (P-285): the slats of the books, or the curtain of the films. It hides the complete room, and the desk with its things
 * stays in front of it. It is one draw call, and it is in the scene only while it moves. With the calm setting, it fades in and out at its place.
 */
export class RoomShutter {
  readonly group = new Group()
  private readonly run = new ShutterRun()
  /** With a picture all the time, the material has only one shader, and the room compiles it before the first way. */
  private readonly blank = createBlank()
  private readonly material = new MeshBasicMaterial({ toneMapped: false, map: this.blank, transparent: prefersReducedMotion() })
  private readonly mesh = new Mesh(new PlaneGeometry(1, 1, FOLDS, 1), this.material)
  private isCurtain = false
  /** The light of the room when the shutter came: from 0 for the lamp to 1 for the night. */
  night = 0

  private readonly endFrame: () => void

  /**
   * @param wake starts the motion again
   * @param endFrame makes the next picture show this moment, see `Motor.endFrame`
   */
  constructor(wake: () => void, endFrame: () => void) {
    this.run.onReady = wake
    this.endFrame = endFrame
    this.mesh.visible = false
    this.mesh.frustumCulled = false
    this.mesh.userData[SOLID] = true
    this.group.add(this.mesh)
  }

  get isMoving(): boolean {
    return this.run.isMoving
  }

  /** It is completely down. */
  get isShut(): boolean {
    return this.run.moment === 0
  }

  /**
   * @param room the ID of the room behind the shutter
   * @param night from 0 in the light of the lamp to 1 in the light of the moon
   * @param change runs behind the shutter
   * @param onUp runs when the reader sees the room again
   */
  cover(room: string, night: number, change: () => void | Promise<void>, onUp: () => void) {
    const isNew = !this.run.isMoving
    this.run.start(change, onUp)
    if (isNew) {
      const look = shutterOf(room)
      this.isCurtain = look === 'curtain'
      this.night = night
      this.material.map = paintShutter(look, window.innerWidth, window.innerHeight, night)
      this.material.transparent = this.run.isFading
      this.material.needsUpdate = true
      playSound('door', { weight: 0.4 })
    }
  }

  /** @returns `false` when the shutter is out of the view, and while it is down and waits */
  step(seconds: number): boolean {
    const wasShut = this.isShut
    const isMoving = this.run.step(seconds)
    // The room changes in the next step. The reader first sees that the shutter is down, also with slow frames.
    if (this.isShut && !wasShut) this.endFrame()
    if (!isMoving) this.putAway()
    return isMoving && !this.run.isWaiting
  }

  /** @param dim how much darker the room behind the desk is now. The shutter has the same light. */
  place(camera: PerspectiveCamera, room: Room, dim: number) {
    this.mesh.visible = this.run.isMoving
    if (!this.mesh.visible) return
    const z = shutterDepth(room)
    const [low, high] = [cornerAt(camera, -1, z), cornerAt(camera, 1, z)]
    // The shutter stands on the floor. The view ends above it, or the reader sees the floor in front of the shutter.
    const bottom = Math.max(low.y, room.floor)
    const [width, height] = [high.x - low.x, high.y - bottom]
    const unit = width / window.innerWidth
    const { isFading, moment } = this.run
    const lift = isFading ? 0 : moment
    this.material.opacity = isFading ? 1 - moment : 1
    // A fade is drawn after everything behind it, and three.js sorts by the place of the mesh.
    this.mesh.position.z = z
    const points = this.mesh.geometry.getAttribute('position') as BufferAttribute
    for (let seam = 0; seam <= FOLDS; seam++) {
      // The slats are stiff, and the curtain makes a soft wave. It stands on the floor, so it can't go down a little before its way up, as the one of the start does.
      const y = bottom + unit * Math.max(0, liftOf(seam, lift, height / unit, !this.isCurtain))
      points.setXYZ(seam, low.x + (width * seam) / FOLDS, y + height, 0)
      points.setXYZ(seam + FOLDS + 1, low.x + (width * seam) / FOLDS, y, 0)
    }
    points.needsUpdate = true
    this.material.color.setScalar(1 - dim)
  }

  /** Ends the way at once, for a thing that leaves the room. */
  finish() {
    this.run.finish()
    this.putAway()
  }

  private putAway() {
    this.mesh.visible = false
    if (this.material.map !== this.blank) this.material.map?.dispose()
    this.material.map = this.blank
  }

  dispose() {
    this.putAway()
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}

/** Nobody sees this picture. */
function createBlank(): DataTexture {
  const picture = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
  picture.colorSpace = SRGBColorSpace
  return picture
}

/** The corner of the view at the depth `z`. @param side -1: at the left below. 1: at the right above */
function cornerAt(camera: PerspectiveCamera, side: -1 | 1, z: number): Vector3 {
  const near = new Vector3(side, side, -1).unproject(camera)
  const far = new Vector3(side, side, 1).unproject(camera)
  return near.lerp(far, (z - near.z) / (far.z - near.z))
}
