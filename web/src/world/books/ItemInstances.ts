import { Color, Group, InstancedBufferAttribute, InstancedMesh, type BufferGeometry, type Ray } from 'three'
import { DRAW_ORDER } from '../drawOrder.ts'
import type { Materials } from '../materials/materials.ts'
import type { Actor } from './Actor.ts'
import { AREAS } from './Boards.ts'
import type { CoverShelf } from './CoverShelf.ts'
import type { ItemBox, ItemKind, PartOfItem, PartOfKind } from './itemKind.ts'
import { castFrom } from '../objects/plainShadow.ts'
import { setReach } from '../picture/reach.ts'
import type { BookUniforms } from '../materials/bookMaterial.ts'
import { ribbonTraits } from './bookForm.ts'
import { smooth, writePose, type Pose } from './pose.ts'
import type { SpineAtlas } from './SpineAtlas.ts'

const CAPACITY = 1024
/** The numbers of `traits.w` for the shader: 0 and 1 are the areas, 2 is free space, and 3 is the drawer. The other two are added to it. */
const FREE = 2
const DRAWER = 3
const FOCUS = 4
const CUT = 8

/** One part of all items near the view: one draw call. */
class Part {
  readonly mesh: InstancedMesh
  readonly sizes = new InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3)
  readonly traits = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4)
  readonly rects = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4)
  readonly covers = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4)
  /** What the front shows, how much of the text is visible, for its fade, and the two numbers of `PartOfItem.shares`. See `createCoverMaterial`. */
  readonly shares = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4)

  constructor(geometry: BufferGeometry, material: InstancedMesh['material'], shadow: InstancedMesh['customDepthMaterial'], hasPictures: boolean, uniforms: BookUniforms) {
    this.mesh = new InstancedMesh(geometry, material, CAPACITY)
    this.mesh.count = 0
    this.mesh.renderOrder = DRAW_ORDER.books
    this.mesh.frustumCulled = false
    this.mesh.castShadow = true
    this.mesh.receiveShadow = true
    this.mesh.customDepthMaterial = shadow
    this.mesh.setColorAt(0, new Color(1, 1, 1))
    setItemReach(this.mesh, this.sizes, this.traits, uniforms)
    geometry.setAttribute('bookSize', this.sizes)
    geometry.setAttribute('traits', this.traits)
    if (!hasPictures) return
    geometry.setAttribute('atlasRect', this.rects)
    geometry.setAttribute('coverRect', this.covers)
    geometry.setAttribute('shares', this.shares)
  }

  add(): number {
    return this.mesh.count++
  }

  upload(...attributes: (InstancedBufferAttribute | null)[]) {
    // For the graphics card, an empty range is the complete buffer.
    if (this.mesh.count === 0) return
    for (const attribute of attributes) {
      if (!attribute) continue
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0, this.mesh.count * attribute.itemSize)
      attribute.needsUpdate = true
    }
  }

  uploadAll() {
    this.upload(this.mesh.instanceMatrix, this.mesh.instanceColor, this.sizes, this.traits, this.rects, this.covers, this.shares)
  }
}

/** One part of an item near the view, and its number in the draw call. */
export interface DrawnPart {
  readonly part: Part
  readonly rules: PartOfKind
  look: PartOfItem
  readonly index: number
}

/** The items near the view on the graphics card. It writes what the actors say and decides nothing. */
export class ItemInstances {
  readonly group = new Group()
  private readonly kind: ItemKind
  private readonly atlas: SpineAtlas
  private readonly covers: CoverShelf
  private readonly parts: { rules: PartOfKind; part: Part }[]
  private count = 0
  private hasNewSizes = false

  constructor(kind: ItemKind, materials: Materials, atlas: SpineAtlas, covers: CoverShelf) {
    this.kind = kind
    this.atlas = atlas
    this.covers = covers
    this.parts = kind.parts.map((rules) => {
      const part = new Part(rules.createGeometry(), rules.materialOf(materials), materials.bookShadow, rules.hasPictures === true || rules.printOf !== undefined, materials.book)
      part.mesh.castShadow = rules.isShadowDrawn !== true
      if (rules.shadow) castFrom(part.mesh, rules.shadow.cast, rules.shadow.seen)
      this.group.add(part.mesh)
      return { rules, part }
    })
  }

  /**
   * Gives each item its instances again. The items in the middle of the view come first: the reader sees only their edges, and they cover the
   * sides of the items beside them. So the graphics card computes no light for these sides. The picture is the same in each order.
   *
   * @param middle the place of the camera from left to right
   */
  fill(actors: Iterable<Actor>, middle: number) {
    for (const { part } of this.parts) part.mesh.count = 0
    this.count = 0
    const inOrder = Array.from(actors).sort((one, other) => Math.abs(one.pose.x - middle) - Math.abs(other.pose.x - middle))
    for (const actor of inOrder) {
      if (this.count >= CAPACITY) break
      this.add(actor)
      this.writeMatrices(actor)
    }
    for (const { part } of this.parts) part.uploadAll()
  }

  private add(actor: Actor) {
    const { book } = actor.place
    this.count++
    actor.drawn = this.parts.flatMap(({ rules, part }): DrawnPart[] => {
      const look = (rules.shownOn === 'front' || rules.isOnlyWithFront) && !actor.hasFront ? null : rules.of(book, actor.size)
      if (!look) return []
      const index = part.add()
      part.sizes.setXYZ(index, ...look.size)
      if (look.color) part.mesh.setColorAt(index, look.color)
      return [{ part, rules, look, index }]
    })
    this.writePictures(actor)
    this.writeTraits(actor)
  }

  /** The item folds or unfolds, so each of its parts gets another size and another place. */
  writeSize(actor: Actor) {
    actor.hasNewSize = false
    for (const drawn of actor.drawn) {
      const look = drawn.rules.of(actor.place.book, actor.size)
      if (!look) continue
      drawn.look = look
      drawn.part.sizes.setXYZ(drawn.index, ...look.size)
    }
    this.hasNewSizes = true
    if (!actor.hasNewPrint) return
    actor.hasNewPrint = false
    this.writePictures(actor)
    this.uploadPictures()
  }

  uploadSizes() {
    if (!this.hasNewSizes) return
    this.hasNewSizes = false
    for (const { part } of this.parts) part.upload(part.sizes)
  }

  writeTraits(actor: Actor) {
    const { area } = actor.place
    // The furniture cuts only the items on its boards, and the ones that come from a hidden board or go there.
    const isCut = actor.mode === 'flight' && actor.isCut
    const isOnBoard = actor.mode === 'shelf' || (actor.mode === 'flight' && !actor.isLeaving && actor.pose.z < 20)
    const number = isCut ? AREAS.indexOf(actor.cutArea) + CUT : actor.isInDrawer ? DRAWER : isOnBoard ? AREAS.indexOf(area) : FREE
    for (const { part: { traits }, rules, look, index } of actor.drawn) {
      if (rules.isCloth) traits.setXYZW(index, ...ribbonTraits(look.traits[0], actor.cloth.value, actor.overhang.value, actor.aboveBoard, rules.around ? frontShown(actor.pose) : 0), number)
      else traits.setXYZW(index, ...look.traits, number + (rules.hasPictures && actor.hasFocus ? FOCUS : 0))
    }
  }

  /** The places of the text and of the cover in their textures. */
  writePictures(actor: Actor) {
    const { book } = actor.place
    this.covers.request(book, false, actor.position === 'face-out')
    // A new item gets its numbers with the next `fill`.
    if (actor.drawn.length === 0) return
    const { part, index } = bodyOf(actor)
    const { printed } = actor
    const text = this.atlas.find(printed)
    if (text) part.rects.setXYZW(index, ...text.rect)
    for (const each of actor.drawn) if (text && each.rules.printOf) each.part.covers.setXYZW(each.index, ...cellOf(this.kind.edge.sizeOf(printed), each.rules.printOf(printed), text.rect))
    const cover = actor.picture === null ? null : this.covers.cell(actor.picture)
    if (cover) part.covers.setXYZW(index, ...cover.rect)
    this.writeShares(actor)
  }

  writeShares(actor: Actor) {
    if (actor.drawn.length === 0) return
    const { part, rules, look, index } = bodyOf(actor)
    const hasText = this.atlas.find(actor.printed)?.isPainted === true
    const front = actor.picture === null || !this.covers.cell(actor.picture) ? 0 : this.covers.isPicture(actor.picture) ? 2 : 1
    part.shares.setXYZW(index, front, hasText ? actor.text.value : 0, ...(rules.sharesAt?.(look, frontShown(actor.pose)) ?? look.shares ?? [0, 0]))
    for (const each of actor.drawn) if (each.rules.printOf) each.part.shares.setXYZW(each.index, hasText ? 1 : 0, 0, ...(each.look.shares ?? [0, 0]))
  }

  writeMatrices(actor: Actor) {
    const { pose, isAway } = actor
    for (const { part, rules, look, index } of actor.drawn) {
      const { array } = part.mesh.instanceMatrix
      const shown = isAway ? 0 : !rules.shownOn ? 1 : actor.hasFront ? frontShown(pose) : 0
      const around = rules.around?.(actor.place.book, frontShown(pose))
      if (around) {
        writePose(array, index, pose, shown, around.x, look.offset[1], around.z)
        turnPart(array, index, around)
      } else writePose(array, index, pose, shown, ...look.offset)
    }
  }

  uploadPictures() {
    for (const { part, rules } of this.parts) if (rules.hasPictures || rules.printOf) part.upload(part.rects, part.covers, part.shares)
  }

  uploadTraits() {
    for (const { part } of this.parts) part.upload(part.traits, part.shares)
  }

  uploadMatrices() {
    for (const { part } of this.parts) part.upload(part.mesh.instanceMatrix)
  }

  /** The distance along the ray to an item, or `Infinity`. */
  distanceTo(actor: Actor, ray: Ray): number {
    const { part, index } = bodyOf(actor)
    return Math.min(...this.kind.boxesOf(actor.size).map((box) => hit(part.mesh.instanceMatrix.array, index * 16, ray, box)))
  }

  /** The matrix, the size, and the solid parts of the item that the graphics card draws. */
  drawnOf(actor: Actor): { matrix: number[]; size: [number, number, number]; boxes: readonly ItemBox[]; stand: { matrix: number[]; box: ItemBox } | null; cut: number; prints: { front: number; edge: number }; ribbon: number[] | null } {
    const { part: { mesh, sizes, traits, shares }, index } = bodyOf(actor)
    const size: [number, number, number] = [sizes.getX(index), sizes.getY(index), sizes.getZ(index)]
    return {
      // The number of the area that cuts the item, or `FREE`.
      cut: traits.getW(index) & 3,
      // What is on the front, see `shares` in `bookMaterial.ts`, and how much of the text on the edge is there.
      prints: { front: shares.getX(index), edge: shares.getY(index) },
      // The matrix of the ribbon.
      ribbon: actor.drawn.filter(({ rules }) => rules.around).map(({ part: { mesh: { instanceMatrix } }, index }) => Array.from(instanceMatrix.array.slice(index * 16, index * 16 + 16)))[0] ?? null,
      matrix: Array.from(mesh.instanceMatrix.array.slice(index * 16, index * 16 + 16)),
      size,
      boxes: this.kind.boxesOf({ thickness: size[0], height: size[1], depth: size[2] }),
      stand: this.standOf(actor),
    }
  }

  /** The stand of an item that shows its front or turns, with the size that it has now. */
  private standOf(actor: Actor): { matrix: number[]; box: ItemBox } | null {
    const drawn = actor.drawn.find(({ rules }) => rules.isStand)
    if (!drawn || frontShown(actor.pose) === 0) return null
    const { part: { mesh }, look: { size: [width, height, depth], legs = 0 }, index } = drawn
    return { matrix: Array.from(mesh.instanceMatrix.array.slice(index * 16, index * 16 + 16)), box: [[0, legs, -depth], [width, height, 0]] }
  }

  /** Draws the frames without some items, or with all of them again, for the tests. */
  hide(actors: readonly Actor[], isHidden: boolean) {
    for (const actor of actors) {
      const { isAway } = actor
      actor.isAway = isHidden || isAway
      this.writeMatrices(actor)
      actor.isAway = isAway
    }
    this.uploadMatrices()
  }

  dispose() {
    for (const { part: { mesh } } of this.parts) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
  }
}

/** The part of a cell of the texts that has one place of the print. @param whole the size of the print */
export function cellOf(whole: { width: number; height: number }, { x, y, width, height }: { x: number; y: number; width: number; height: number }, [left, top, cellWidth, cellHeight]: readonly [number, number, number, number]) {
  return [left + (x / whole.width) * cellWidth, top + (y / whole.height) * cellHeight, (width / whole.width) * cellWidth, (height / whole.height) * cellHeight] as const
}

/** The part with the text and the front. The other parts hang on it. */
function bodyOf(actor: Actor): DrawnPart {
  const body = actor.drawn.find(({ rules }) => rules.hasPictures)
  if (!body) throw new Error(`The item "${actor.place.book.title}" has no part with pictures.`)
  return body
}

/** The distance along the ray to a box of an item, or `Infinity`. */
function hit(m: ArrayLike<number>, at: number, ray: Ray, [from, to]: ItemBox): number {
  const { origin, direction } = ray
  const px = origin.x - (m[at + 12] ?? 0)
  const py = origin.y - (m[at + 13] ?? 0)
  const pz = origin.z - (m[at + 14] ?? 0)
  let near = 0
  let far = Infinity
  for (let axis = 0; axis < 3; axis++) {
    const x = m[at + axis * 4] ?? 0
    const y = m[at + axis * 4 + 1] ?? 0
    const z = m[at + axis * 4 + 2] ?? 0
    const start = px * x + py * y + pz * z
    const speed = direction.x * x + direction.y * y + direction.z * z
    const low = from[axis] ?? 0
    const high = to[axis] ?? 0
    if (Math.abs(speed) < 1e-9) {
      if (start < low || start > high) return Infinity
      continue
    }
    const a = (low - start) / speed
    const b = (high - start) / speed
    near = Math.max(near, Math.min(a, b))
    far = Math.min(far, Math.max(a, b))
  }
  return near <= far ? near : Infinity
}

/** The raised bands and the headbands stand out of the size of the book. */
const BANDS_MM = 5
/** The shader swings the free end of a ribbon by its traits, see `createRibbonMaterial`. The slanted end is longer than the ribbon, see `createTail`. */
const RIBBON = { across: 60, depth: 40, curl: 4, end: 4, hang: 24 }

/** The shader makes the item from the size of the instance, see `bookMaterial.ts`. */
export function setItemReach(mesh: InstancedMesh, sizes: InstancedBufferAttribute, traits: InstancedBufferAttribute, { uClip }: BookUniforms) {
  setReach(mesh, {
    looks: ['atlasRect', 'coverRect', 'shares'],
    boxOf: ({ instanceMatrix }, index, box) => {
      const [width, height, depth] = [sizes.getX(index), sizes.getY(index), sizes.getZ(index)]
      box.min.set(-BANDS_MM, -BANDS_MM, -depth - BANDS_MM)
      box.max.set(width + BANDS_MM, height + BANDS_MM, BANDS_MM)
      // A ribbon hangs down from its origin, and it has no depth.
      if (depth > 1) return
      // A ribbon of silk bends to the floor on a lying book, and it hangs away from the spine of a tipped one.
      const isSilk = depth > 0 && depth < 1
      // Over the head of a lying book it stands on its edge, so it is higher than the head by a half of its width. Its end goes out to the edge of the board.
      const toBoardEdge = Math.max(0, -(instanceMatrix.array[index * 16 + 14] ?? 0))
      const [across, out] = [Math.abs(traits.getY(index)) * RIBBON.across + (isSilk ? height : 0), RIBBON.curl + (isSilk ? Math.max(RIBBON.hang, toBoardEdge) : Math.abs(traits.getZ(index)) * RIBBON.depth)]
      box.min.set(-across - 1, -height - RIBBON.end, -out)
      box.max.set(width + across + 1, 1 + (isSilk ? width / 2 : 0), out)
    },
    rangeOf: (_, index) => {
      // A book that flies to a hidden board, or through the room, isn't cut at its own height.
      const area = traits.getW(index) & (CUT + DRAWER)
      const { value: clip } = uClip
      return area === 0 ? [clip[0], clip[1]] : area === 1 ? [clip[2], clip[3]] : null
    },
  })
}

/** Turns a part around the upright axis of its item, at its own origin. @param deep the size of the part from the back to the front */
function turnPart(array: { [index: number]: number }, index: number, { angle, deep }: { angle: number; deep: number }) {
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
  for (let row = index * 16; row < index * 16 + 3; row++) {
    const [across, out] = [array[row] ?? 0, array[row + 8] ?? 0]
    array[row] = cos * across - sin * out
    array[row + 8] = (sin * across + cos * out) * deep
  }
}

/** How far an item turned its front to the reader, from 0 to 1. The stand unfolds with it, and the ribbon goes around the head. */
const frontShown = ({ yaw }: Pick<Pose, 'yaw'>) => smooth(0.5, 1, Math.sin(-yaw))
