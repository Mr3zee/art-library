import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, PlaneGeometry, Quaternion, Vector3 } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { Materials } from '../materials/materials.ts'
import { GRAIN_TILE } from '../objects/SolidBuilder.ts'
import { Spring, type Motor } from '../springs.ts'
import { InkPicture } from './InkPicture.ts'
import { notePose, shadeBelow } from './noteShape.ts'
import type { Sheet } from './spread.ts'

/** The note passes above the stamp, which is 62 mm high at the start of its fall. */
export const NOTE_LIFT_MM = 68
/** The distance between two layers of the folded paper. In the pocket, the layers are pressed flat. */
const LAYER = 0.25
const LAYERS_SIDE = 5.2
const PRESSED = 0.054
/** A book that goes back doesn't wait for a slow note. */
const HURRIED = 0.55
/**
 * A crease of a paper that was folded flat, in millimeters from the fold: the broken fibers, and the end of its slope. `steep` and `loose` are the
 * slopes at the fold and of the whole panel, which never gets flat again. Where two folds cross, the paper has a small pucker: `pucker` is the part of the
 * slopes that stays there. The light of a page is even by day, so only a steep slope shows in it.
 */
const CREASE = { fibers: 0.3, end: 2.1, steep: 0.62, loose: 0.075, tint: 0.76, pucker: 0.3 }

/** Where the note is, in the coordinates of the thing that has it. */
export interface NotePlaces {
  /** The two sheets on the pages, for the text on them. */
  folded: Sheet
  open: Sheet
  /** The middle panel of the folded note: its lower left corner. */
  start: Matrix4
  /** The same panel on the open sheet. */
  end: Matrix4
  /** The way out of the pocket. */
  out: Vector3
  /** The way to the reader, over the stamp. */
  lift: Vector3
}

interface Hinges {
  side: Group
  upper: Group[]
  lower: Group[]
}

/**
 * The folded note of the reader. It is a part of the open item: in a book, it goes from the pocket on the cover to the page on the right, and back. One spring gives its place and all its folds, so it can turn back at each point of its way.
 */
export class FoldedNote {
  readonly group = new Group()
  private readonly materials: Materials
  private readonly motor: Motor
  private readonly way = new Spring(0, 0.0004, tokens['motion.note'])
  private readonly owned: { dispose: () => void }[] = []
  private readonly start = { position: new Vector3(), turn: new Quaternion() }
  private readonly end = { position: new Vector3(), turn: new Quaternion() }
  private readonly out = new Vector3()
  private readonly lift = new Vector3()
  private hinges: Hinges = { side: new Group(), upper: [], lower: [] }
  /** The only panel that is visible in the pocket. */
  private outer: Mesh | null = null
  private shade: Mesh | null = null
  private size = { width: 0, height: 0 }
  private isMoving = false
  readonly ink: InkPicture
  layer: HTMLElement | null = null
  /** The note is back in its pocket. */
  onBack: () => void = () => undefined
  onChange: () => void = () => undefined
  private onRest: (isOut: boolean) => void = () => undefined

  constructor(materials: Materials, motor: Motor) {
    this.materials = materials
    this.motor = motor
    this.ink = new InkPicture(materials.noteInk.uInk)
  }

  /**
   * @param layer the elements with the real text, or `null` when they go away
   * @param onRest tells when the note came to rest, on the page or in its pocket
   */
  attach(layer: HTMLElement | null, onRest: (isOut: boolean) => void = () => undefined) {
    this.layer = layer
    this.onRest = onRest
  }

  /** It isn't in its pocket. */
  get isAway(): boolean {
    return this.isMoving || this.way.value > 0
  }

  /** It lies open on the page. */
  get isOpen(): boolean {
    return !this.isMoving && this.way.value === 1
  }

  /** The reader wants it out of the pocket. */
  get isWanted(): boolean {
    return this.way.target === 1
  }

  get isOnItsWay(): boolean {
    return this.isMoving
  }

  /** The way from the pocket (0) to the page (1). */
  get progress(): number {
    return this.way.value
  }

  /** Builds the note. While it is out, for example after a new size of the window, it stays where it is on its way. */
  build({ folded, open, start, end, out, lift }: NotePlaces) {
    const { value, target } = this.way
    this.clear()
    const { width, height: tall } = folded
    this.size = { width, height: tall }
    const scale = new Vector3()
    start.decompose(this.start.position, this.start.turn, scale)
    end.decompose(this.end.position, this.end.turn, scale)
    this.out.copy(out)
    this.lift.copy(lift)

    const face = (x: number, y: number, side: 'front' | 'back', ink: Sheet | null, folds: Folds) => {
      const geometry = createFace(x, y, width, tall, side, ink, folds)
      const mesh = new Mesh(geometry, this.materials.privateNote)
      mesh.receiveShadow = true
      mesh.castShadow = side === 'front'
      this.owned.push(geometry)
      return mesh
    }
    const side = new Group()
    side.position.x = width
    this.hinges = { side, upper: [], lower: [] }
    for (const [column, parent] of [this.group, side].entries()) {
      const upper = new Group()
      upper.position.y = tall
      const lower = new Group()
      this.hinges.upper.push(upper)
      this.hinges.lower.push(lower)
      const ink = (row: number): Sheet => ({ left: open.left + column * width, top: open.top + row * tall, width, height: tall })
      const across: Folds = column === 0 ? { right: true } : { left: true }
      const back = face(0, 0, 'back', column === 1 ? folded : null, { ...across, top: true, bottom: true })
      if (column === 1) this.outer = back
      parent.add(face(0, 0, 'front', ink(1), { ...across, top: true, bottom: true }), back, upper, lower)
      upper.add(face(0, 0, 'front', ink(0), { ...across, bottom: true }), face(0, 0, 'back', null, { ...across, bottom: true }))
      lower.add(face(0, -tall, 'front', ink(2), { ...across, top: true }), face(0, -tall, 'back', null, { ...across, top: true }))
    }
    const under = new PlaneGeometry(1, 1)
    this.owned.push(under)
    this.shade = new Mesh(under, this.materials.shade)
    this.group.add(side, this.shade)
    this.way.jump(value)
    if (target !== value) this.move(target)
    this.place()
  }

  /** Takes the note out of its pocket and lays it open on the page. */
  pull() {
    if (this.way.target === 1) return
    playSound('paper')
    this.way.configure(tokens['motion.note'])
    this.move(1)
  }

  /** Folds the note and puts it into its pocket. @param isHurried the book goes back at the same time */
  putBack(isHurried = false) {
    if (isHurried) this.way.configure({ ...tokens['motion.note'], duration: tokens['motion.note'].duration * HURRIED })
    if (this.way.target === 0) return
    if (!isHurried) this.way.configure(tokens['motion.note'])
    playSound('paper')
    this.move(0)
  }

  private move(target: number) {
    this.way.aim(target)
    this.isMoving = true
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const isMoving = this.way.step(seconds)
    if (!isMoving) this.isMoving = false
    this.place()
    this.onChange()
    if (isMoving) return true
    this.onRest(this.way.value === 1)
    if (this.way.value === 0) this.onBack()
    return false
  }

  private place() {
    const { group, hinges, size } = this
    const value = Math.min(1, Math.max(0, this.way.value))
    const { rise, cross, lift, side, upper, lower } = notePose(value)
    const { position, quaternion } = group
    position.copy(this.start.position)
    position.addScaledVector(this.out, rise)
    position.lerp(this.end.position, cross)
    position.addScaledVector(this.lift, lift)
    quaternion.slerpQuaternions(this.start.turn, this.end.turn, cross)
    const loose = Math.min(1, lift * 3 + cross)
    group.scale.z = PRESSED + (1 - PRESSED) * loose
    hinges.side.rotation.y = -Math.PI * (1 - side)
    hinges.side.position.z = LAYERS_SIDE * LAYER * (1 - side)
    for (const each of hinges.upper) {
      each.rotation.x = Math.PI * (1 - upper)
      each.position.z = LAYER * (1 - upper)
    }
    for (const each of hinges.lower) {
      each.rotation.x = -Math.PI * (1 - lower)
      each.position.z = 2 * LAYER * (1 - lower)
    }
    // Only one panel is visible while the note is flat, so the other ones can't shine through it.
    const isFlat = loose === 0
    group.traverse((object) => {
      if (object instanceof Mesh && object !== this.shade) object.visible = !isFlat || object === this.outer
    })
    if (this.shade) {
      const wide = size.width * (1 + side)
      const [low, high] = [-size.height * lower - shadeBelow(this.out.y * rise), size.height * (1 + upper) + 1.8]
      this.shade.scale.set(wide + 6, high - low, 1)
      this.shade.position.set(wide / 2 + 0.4, (low + high) / 2, -0.9)
    }
    group.updateMatrixWorld()
  }

  /** Paints the text of the note for the 3D scene, see `PulledBook.paintInk`. */
  paintInk(note: HTMLElement, ratio: number) {
    this.ink.paint(note, ratio)
    if (this.materials.noteInk.uInkShare.value > 0) this.motor.redraw()
  }

  clear() {
    this.motor.stop(this.step)
    this.way.jump(0)
    this.isMoving = false
    this.group.clear()
    this.outer = null
    this.shade = null
    for (const each of this.owned.splice(0)) each.dispose()
  }
}

/** The edges of a panel where the sheet goes on. */
interface Folds {
  left?: true
  right?: true
  top?: true
  bottom?: true
}

/** @param index the place in the six lines of a panel @returns the normal leans so much to the side of the larger coordinate */
function slopeOf(index: number, first?: true, last?: true): number {
  const slopes = [CREASE.steep, CREASE.steep, CREASE.loose]
  if (index < 3) return first ? -(slopes[index] ?? 0) : 0
  return last ? (slopes[5 - index] ?? 0) : 0
}

/**
 * One side of a panel. Both panels at a fold sink to it, so the one side of a crease looks to the lamp, and the other one is darker. The outer edges of
 * the sheet have no crease.
 *
 * @param ink the part of the pages whose text is on this side, or `null` for a blank side
 */
function createFace(x: number, y: number, width: number, height: number, side: 'front' | 'back', ink: Sheet | null, folds: Folds): BufferGeometry {
  const sharesOf = (size: number) => [0, CREASE.fibers / size, CREASE.end / size, 1 - CREASE.end / size, 1 - CREASE.fibers / size, 1]
  const [columns, rows] = [sharesOf(width), sharesOf(height)]
  const sign = side === 'front' ? 1 : -1
  const [positions, normals, uvs, tints, spread, indices]: number[][] = [[], [], [], [], [], []]
  for (const [rowIndex, row] of rows.entries()) {
    for (const [columnIndex, column] of columns.entries()) {
      const [slopeX, slopeY] = [slopeOf(columnIndex, folds.left, folds.right), slopeOf(rowIndex, folds.bottom, folds.top)]
      const isCrossing = Math.abs(slopeX) === CREASE.steep && Math.abs(slopeY) === CREASE.steep
      const [leanX, leanY] = isCrossing ? [slopeX * CREASE.pucker, slopeY * CREASE.pucker] : [slopeX, slopeY]
      const isEdge = (row === 0 && folds.bottom) || (row === 1 && folds.top) || (column === 0 && folds.left) || (column === 1 && folds.right)
      const long = Math.hypot(leanX, leanY, 1)
      positions?.push(x + column * width, y + row * height, 0)
      normals?.push((sign * leanX) / long, (sign * leanY) / long, sign / long)
      uvs?.push((x + column * width) / GRAIN_TILE.length, (y + row * height) / GRAIN_TILE.width)
      tints?.push(isCrossing ? 0.92 : isEdge ? CREASE.tint : 1)
      const across = side === 'front' ? column : 1 - column
      if (ink) spread?.push(ink.left + across * ink.width, ink.top + (1 - row) * ink.height)
      else spread?.push(0, -1000)
    }
  }
  const count = columns.length
  for (let row = 0; row + 1 < count; row++) {
    for (let column = 0; column + 1 < count; column++) {
      const at = row * count + column
      const [a, b, c, d] = [at, at + 1, at + count + 1, at + count]
      if (side === 'front') indices?.push(a, b, c, a, c, d)
      else indices?.push(a, c, b, a, d, c)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions ?? []), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals ?? []), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs ?? []), 2))
  geometry.setAttribute('tint', new BufferAttribute(new Float32Array(tints ?? []), 1))
  geometry.setAttribute('spread', new BufferAttribute(new Float32Array(spread ?? []), 2))
  geometry.setIndex(indices ?? [])
  return geometry
}
