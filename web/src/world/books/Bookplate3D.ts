import { BufferAttribute, BufferGeometry, Group, Mesh, PlaneGeometry, type Material } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { DRAW_ORDER } from '../drawOrder.ts'
import type { Materials } from '../materials/materials.ts'
import { SOLID } from '../solidMarks.ts'
import { SoftSpring, type Motor } from '../springs.ts'
import { InkPicture } from './InkPicture.ts'
import { platePose } from './plateShape.ts'
import type { Sheet } from './spread.ts'

const THICKNESS = 0.3
/** The distance between the paper and the middle of the plate. */
const ABOVE_PAGE = 0.36
/** The hand takes the plate for a half of the time, so both halves of the turn have the same speed. */
const TAKE = tokens['motion.turn'] * 0.5
const TURN = { duration: (tokens['motion.turn'] * 0.62) / 1000, bounce: 0 }
/** An item that goes back doesn't wait for a slow plate. */
const HURRIED = 0.6
const TILE = 325
const EDGE = 2.4

/**
 * The bookplate on the title page of a book, or the label on the card of a film: a small printed card. One side is for an item that friends see,
 * and the other one for a hidden item. One spring turns it over, so it can turn back at each point of its way.
 */
export class Bookplate3D {
  /** Its origin is at the left lower corner of the paper, which looks along X. In a book, it bends with the upper sheet of the block. */
  readonly group = new Group()
  /** Its two sides, for the collision check of the tests. */
  readonly card = new Group()
  /** One picture with both prints: the side for friends, and below it the side of a hidden item. The graphics card has a limited number of pictures. */
  readonly ink: InkPicture
  layer: HTMLElement | null = null
  private readonly materials: Materials
  private readonly motor: Motor
  private readonly side = new SoftSpring(0, 0.0004, TURN, TAKE)
  private readonly owned: { dispose: () => void }[] = []
  /** The elements tell the place, and they can come before the item. */
  private place: { itemId: string; sheet: Sheet } | null = null
  private item: { itemId: string; height: number } | null = null
  private faces: [Mesh, Mesh] | null = null
  private shade: Mesh | null = null
  private isTurning = false
  /** The plate came to rest. */
  onRest: () => void = () => undefined
  onChange: () => void = () => undefined
  private onTurning: (isTurning: boolean) => void = () => undefined

  constructor(materials: Materials, motor: Motor) {
    this.materials = materials
    this.motor = motor
    this.ink = new InkPicture(materials.plateInks[0].uInk)
  }

  get isMoving(): boolean {
    return this.isTurning
  }

  /** From 0 for the side for friends to 1 for the side of a hidden item. */
  get progress(): number {
    return this.side.value
  }

  /**
   * @param layer the elements with the real print, or `null` when they go away
   * @param onTurning tells when the plate starts to turn, and when it lies on its paper again
   */
  attach(layer: HTMLElement | null, onTurning: (isTurning: boolean) => void = () => undefined) {
    this.layer = layer
    this.onTurning = onTurning
    if (!layer) this.place = null
  }

  /** Lays the plate on the paper of an item. @param sheet its place there */
  lay(itemId: string, sheet: Sheet, isHidden: boolean) {
    this.place = { itemId, sheet }
    if (!this.isTurning) this.side.jump(isHidden ? 1 : 0)
    this.build()
    this.motor.redraw()
  }

  /** The item comes to the reader. @param height the height of the paper */
  start(itemId: string, height: number) {
    this.item = { itemId, height }
    this.build()
  }

  /** Turns the plate over. It keeps its speed when it turns back on its way. */
  turn(isHidden: boolean) {
    const target = isHidden ? 1 : 0
    if (this.side.target === target) return
    playSound('paper')
    this.side.configure(TURN)
    this.side.aim(target)
    if (!this.isTurning) {
      this.isTurning = true
      this.onTurning(true)
    }
    this.motor.start(this.step)
  }

  /** The item waits for the plate, so the same motion is faster. */
  hurry() {
    this.side.configure({ ...TURN, duration: TURN.duration * HURRIED })
  }

  private readonly step = (seconds: number): boolean => {
    const isMoving = this.side.step(seconds)
    if (!isMoving) this.isTurning = false
    this.pose()
    this.onChange()
    if (isMoving) return true
    this.onTurning(false)
    this.onRest()
    return false
  }

  private build() {
    const { place, item, group, card } = this
    if (!place || !item || place.itemId !== item.itemId) return
    this.empty()
    const { left, top, width, height } = place.sheet
    const paper = (geometry: BufferGeometry, material: Material) => {
      const mesh = new Mesh(geometry, material)
      mesh.receiveShadow = true
      // The light of the lamp is almost level here, so a real shadow falls far beside the plate and looks like another thing.
      mesh.userData[SOLID] = true
      mesh.renderOrder = DRAW_ORDER.openBook
      this.owned.push(geometry)
      return mesh
    }
    const faces: [Mesh, Mesh] = [paper(createFace(width, height, 1), this.materials.plateShown), paper(createFace(width, height, -1), this.materials.plateHidden)]
    const under = new PlaneGeometry(width + EDGE, height + EDGE)
    this.owned.push(under)
    const shade = new Mesh(under, this.materials.shade)
    this.faces = faces
    this.shade = shade
    card.add(...faces)
    for (const part of [card, shade]) part.position.set(ABOVE_PAGE, item.height - top - height / 2, -left - width / 2)
    shade.position.x = ABOVE_PAGE / 2
    shade.position.y -= 0.4
    shade.rotation.y = Math.PI / 2
    group.add(shade, card)
    this.pose()
  }

  private pose() {
    const { place, faces, shade, card } = this
    if (!place || !faces || !shade) return
    const { angle, lift } = platePose(this.side.value, place.sheet.width)
    card.rotation.y = Math.PI / 2 + angle
    card.position.x = ABOVE_PAGE + lift
    // Only the upper side is there at rest, so the other one can't shine through at a very flat angle.
    faces[0].visible = this.isTurning || angle < Math.PI / 2
    faces[1].visible = this.isTurning || angle > Math.PI / 2
    // The shadow of a card that stands on its edge is narrow.
    shade.scale.x = Math.max(0.12, Math.abs(Math.cos(angle)))
    this.group.updateMatrixWorld()
  }

  /** Paints the two prints for the 3D scene, see `PulledBook.paintInk`. */
  paintInk(sides: readonly [HTMLElement, HTMLElement], ratio: number) {
    this.ink.paint(sides[0], ratio, [sides[1]])
    if (this.materials.plateInks[0].uInkShare.value > 0) this.motor.redraw()
  }

  private empty() {
    this.group.clear()
    this.card.clear()
    this.faces = null
    this.shade = null
    for (const each of this.owned.splice(0)) each.dispose()
  }

  /** The item is back. The place stays, because it can be the one of the next item. */
  clear() {
    this.motor.stop(this.step)
    this.side.jump(this.side.target)
    this.isTurning = false
    this.item = null
    this.empty()
  }

  forgetInk() {
    this.ink.forget()
  }
}

/** One side of the plate with a half of its edge. Its middle is at the origin, and the picture of the print is as large as the side. */
function createFace(width: number, height: number, sign: 1 | -1): BufferGeometry {
  const [x, y, z] = [width / 2, height / 2, THICKNESS / 2]
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const tints: number[] = []
  const spread: number[] = []
  const indices: number[] = []
  type Corner = readonly [number, number, number]
  const add = (corners: readonly [Corner, Corner, Corner, Corner], normal: Corner, tint: number, ink: readonly (readonly [number, number])[] | null) => {
    const at = positions.length / 3
    corners.forEach((corner, index) => {
      positions.push(...corner)
      normals.push(...normal)
      uvs.push((corner[0] + corner[2]) / TILE, (corner[1] + corner[2]) / TILE)
      tints.push(tint)
      spread.push(...(ink?.[index] ?? [0, -1000]))
    })
    indices.push(at, at + 1, at + 2, at, at + 2, at + 3)
  }
  // From the lower left corner, against the clock, as the reader of this side sees it. The ink goes from -1 to 1, and each side has its half of the height, see `uInkSize`.
  const top = sign === 1 ? 0 : 1
  add([[-x * sign, -y, z * sign], [x * sign, -y, z * sign], [x * sign, y, z * sign], [-x * sign, y, z * sign]], [0, 0, sign], 1, [[-1, top + 1], [1, top + 1], [1, top], [-1, top]])
  const [low, high] = sign === 1 ? [0, z] : [-z, 0]
  add([[x, -y, high], [x, -y, low], [x, y, low], [x, y, high]], [1, 0, 0], 0.9, null)
  add([[-x, -y, low], [-x, -y, high], [-x, y, high], [-x, y, low]], [-1, 0, 0], 0.9, null)
  add([[-x, y, high], [x, y, high], [x, y, low], [-x, y, low]], [0, 1, 0], 0.9, null)
  add([[-x, -y, low], [x, -y, low], [x, -y, high], [-x, -y, high]], [0, -1, 0], 0.9, null)
  const geometry = new BufferGeometry()
  for (const [name, values, size] of [['position', positions, 3], ['normal', normals, 3], ['uv', uvs, 2], ['tint', tints, 1], ['spread', spread, 2]] as const) {
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size))
  }
  geometry.setIndex(indices)
  return geometry
}
