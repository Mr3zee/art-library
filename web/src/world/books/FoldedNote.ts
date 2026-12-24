import { BufferAttribute, BufferGeometry, CanvasTexture, Group, LinearFilter, Matrix4, Mesh, PlaneGeometry, Quaternion, Vector3 } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { Materials } from '../materials/materials.ts'
import type { Rect } from '../papers/rect.ts'
import { Spring, type Motor } from '../springs.ts'
import { NOTE_CORNER_MM, notePose, noteSheets } from './noteShape.ts'
import type { Sheet } from './spread.ts'

/** The note passes above the stamp, which is 62 mm high at the start of its fall. */
const LIFT_MM = 68
/** The distance between two layers of the folded paper. In the pocket, the layers are pressed flat. */
const LAYER = 0.25
const LAYERS_SIDE = 5.2
const PRESSED = 0.054
/** The depth of the note between the card and the front of the pocket. */
const POCKET_X = -0.5
const PAGE_X = 1.1
/** A book that goes back doesn't wait for a slow note. */
const HURRIED = 0.55
const TILE = 325
const CREASE = 0.035

interface Hinges {
  side: Group
  upper: Group[]
  lower: Group[]
}

/**
 * The folded note of the reader. It is a part of the open book: it goes from the pocket on the cover to the page on the right,
 * and back. One spring gives its place and all its folds, so it can turn back at each point of its way.
 */
export class FoldedNote {
  readonly group = new Group()
  private readonly materials: Materials
  private readonly motor: Motor
  private readonly way = new Spring(0, 0.0004, tokens['motion.note'])
  private readonly owned: { dispose: () => void }[] = []
  private readonly start = { position: new Vector3(), turn: new Quaternion() }
  private readonly end = { position: new Vector3(), turn: new Quaternion() }
  private depth = 0
  private hinges: Hinges = { side: new Group(), upper: [], lower: [] }
  /** The only panel that is visible in the pocket. */
  private outer: Mesh | null = null
  private shade: Mesh | null = null
  private size = { width: 0, height: 0 }
  private isMoving = false
  private picture: CanvasTexture | null = null
  inkPlace: { rect: Rect; width: number; height: number } | null = null
  layer: HTMLElement | null = null
  /** The note is back in its pocket. */
  onBack: () => void = () => undefined
  onChange: () => void = () => undefined
  private onRest: (isOut: boolean) => void = () => undefined

  constructor(materials: Materials, motor: Motor) {
    this.materials = materials
    this.motor = motor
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

  /**
   * Builds the note for a book.
   *
   * @param height the height of the book
   * @param toCover the place of the pages of the block, seen from the open cover
   * @param pageX the depth of the page on the right in the book
   * @param fold the depth of the fold in the book
   */
  build(pages: Parameters<typeof noteSheets>[0], height: number, toCover: Matrix4, pageX: number, fold: number) {
    this.clear()
    const { folded, open } = noteSheets(pages)
    const { width, height: tall } = folded
    this.size = { width, height: tall }
    this.depth = tall - NOTE_CORNER_MM
    this.start.position.set(POCKET_X, height - folded.top - tall, folded.left)
    this.start.turn.setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2)
    const page = new Matrix4().makeRotationY(Math.PI / 2).setPosition(pageX + PAGE_X, height - open.top - 2 * tall, -fold - open.left)
    page.premultiply(toCover).decompose(this.end.position, this.end.turn, new Vector3())

    const face = (x: number, y: number, side: 'front' | 'back', ink: Sheet | null) => {
      const geometry = createFace(x, y, width, tall, side, ink)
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
      const back = face(0, 0, 'back', column === 1 ? folded : null)
      if (column === 1) this.outer = back
      parent.add(face(0, 0, 'front', ink(1)), back, upper, lower)
      upper.add(face(0, 0, 'front', ink(0)), face(0, 0, 'back', null))
      lower.add(face(0, -tall, 'front', ink(2)), face(0, -tall, 'back', null))
    }
    const under = new PlaneGeometry(1, 1)
    this.owned.push(under)
    this.shade = new Mesh(under, this.materials.shade)
    this.group.add(side, this.shade)
    this.way.jump(0)
    this.isMoving = false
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
    position.y += rise * this.depth
    position.lerp(this.end.position, cross)
    position.x -= lift * LIFT_MM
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
      const edge = 6
      const [wide, high] = [size.width * (1 + side), size.height * (1 + upper + lower)]
      this.shade.scale.set(wide + edge, high + edge, 1)
      this.shade.position.set(wide / 2 + 0.4, (size.height * (1 + upper - lower)) / 2 - 1.2, -0.9)
    }
    group.updateMatrixWorld()
  }

  setInk(canvas: HTMLCanvasElement, rect: Rect) {
    this.inkPlace = { rect, width: window.innerWidth, height: window.innerHeight }
    this.forgetInk()
    this.picture = new CanvasTexture(canvas)
    this.picture.premultiplyAlpha = true
    this.picture.generateMipmaps = false
    this.picture.minFilter = LinearFilter
    this.picture.anisotropy = 4
    this.materials.noteInk.uInk.value = this.picture
    if (this.materials.noteInk.uInkShare.value > 0) this.motor.redraw()
  }

  /** The picture has a private text, so it goes away with the book. */
  forgetInk() {
    this.picture?.dispose()
    this.picture = null
    this.materials.noteInk.uInk.value = null
  }

  get hasInk(): boolean {
    return this.picture !== null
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

/**
 * One side of a panel. The light changes at its edges, so the open sheet shows its creases.
 *
 * @param ink the part of the pages whose text is on this side, or `null` for a blank side
 */
function createFace(x: number, y: number, width: number, height: number, side: 'front' | 'back', ink: Sheet | null): BufferGeometry {
  const shares = [0, CREASE, 1 - CREASE, 1]
  const sign = side === 'front' ? 1 : -1
  const [positions, normals, uvs, tints, spread, indices]: number[][] = [[], [], [], [], [], []]
  for (const row of shares) {
    for (const column of shares) {
      const isEdge = [0, 1].includes(row) || [0, 1].includes(column)
      const lean = (share: number) => (share === 0 ? 0.12 : share === 1 ? -0.12 : 0)
      const [leanX, leanY] = [lean(column), lean(row)]
      positions?.push(x + column * width, y + row * height, 0)
      normals?.push(leanX, leanY, sign * Math.sqrt(1 - leanX * leanX - leanY * leanY))
      uvs?.push((x + column * width) / TILE, (y + row * height) / TILE)
      tints?.push(isEdge ? 0.93 : 1)
      const across = side === 'front' ? column : 1 - column
      if (ink) spread?.push(ink.left + across * ink.width, ink.top + (1 - row) * ink.height)
      else spread?.push(0, -1000)
    }
  }
  const count = shares.length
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
