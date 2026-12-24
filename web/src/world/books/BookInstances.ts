import type { BookView } from 'art-library-client'
import { Color, Group, InstancedBufferAttribute, InstancedMesh, type BufferGeometry, type Ray } from 'three'
import { tokens } from '../../design/design.ts'
import { DRAW_ORDER } from '../drawOrder.ts'
import type { Materials } from '../materials/materials.ts'
import type { Actor } from './Actor.ts'
import { AREAS } from './Boards.ts'
import { chance, clothColor, ribbonColor, ribbonLength, wearOf } from './bookStyle.ts'
import { BOARD_MM, createCase, createPages, createRibbon, CURVE, OVERHANG_MM, type Binding } from './caseGeometry.ts'
import type { CoverShelf } from './CoverShelf.ts'
import { isGilded } from './paintSpine.ts'
import { setReach } from '../picture/reach.ts'
import type { BookUniforms } from '../materials/bookMaterial.ts'
import { writePose } from './pose.ts'
import type { SpineAtlas } from './SpineAtlas.ts'

const CAPACITY = 1024
/** The ribbon of a closed book bends from its upper end. */
export const HEAD_STIFFNESS = 2
/** The numbers of `traits.w` for the shader: 0 and 1 are the areas, 2 is free space, and 3 is the drawer. The other two are added to it. */
const FREE = 2
const DRAWER = 3
const FOCUS = 4
const CUT = 8

/** One part of all books near the view: one draw call. */
class Part {
  readonly mesh: InstancedMesh
  readonly sizes = new InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3)
  readonly traits = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4)
  readonly rects = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4)
  readonly covers = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4)
  /** Whether the cover is visible, and how much of the text is visible, for its fade. */
  readonly shares = new InstancedBufferAttribute(new Float32Array(CAPACITY * 2), 2)

  constructor(geometry: BufferGeometry, material: InstancedMesh['material'], shadow: InstancedMesh['customDepthMaterial'], hasPictures: boolean, uniforms: BookUniforms) {
    this.mesh = new InstancedMesh(geometry, material, CAPACITY)
    this.mesh.count = 0
    this.mesh.renderOrder = DRAW_ORDER.books
    this.mesh.frustumCulled = false
    this.mesh.castShadow = true
    this.mesh.receiveShadow = true
    this.mesh.customDepthMaterial = shadow
    this.mesh.setColorAt(0, new Color(1, 1, 1))
    setBookReach(this.mesh, this.sizes, this.traits, uniforms)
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

/** The books near the view on the graphics card. It writes what the actors say and decides nothing. */
export class BookInstances {
  readonly group = new Group()
  private readonly atlas: SpineAtlas
  private readonly covers: CoverShelf
  private readonly cases: Record<Binding, Part>
  private readonly pages: Part
  private readonly ribbons: Part
  private readonly parts: Part[]
  private readonly color = new Color()

  constructor(materials: Materials, atlas: SpineAtlas, covers: CoverShelf) {
    this.atlas = atlas
    this.covers = covers
    const part = (geometry: BufferGeometry, material: InstancedMesh['material'], hasPictures = false) => {
      const created = new Part(geometry, material, materials.bookShadow, hasPictures, materials.book)
      this.group.add(created.mesh)
      return created
    }
    this.cases = {
      CLOTH: part(createCase('CLOTH', 'whole'), materials.cover.CLOTH, true),
      PAPER: part(createCase('PAPER', 'whole'), materials.cover.PAPER, true),
      LEATHER: part(createCase('LEATHER', 'whole'), materials.cover.LEATHER, true),
    }
    this.pages = part(createPages(), materials.pages)
    this.ribbons = part(createRibbon(), materials.ribbon)
    this.parts = [...Object.values(this.cases), this.pages, this.ribbons]
  }

  /**
   * Gives each book its instances again. The books in the middle of the view come first: the reader sees only their spines, and they cover the
   * sides of the books beside them. So the graphics card computes no light for these sides. The picture is the same in each order.
   *
   * @param middle the place of the camera from left to right
   */
  fill(actors: Iterable<Actor>, middle: number) {
    for (const part of this.parts) part.mesh.count = 0
    const inOrder = Array.from(actors).sort((one, other) => Math.abs(one.pose.x - middle) - Math.abs(other.pose.x - middle))
    for (const actor of inOrder) {
      if (this.pages.mesh.count >= CAPACITY) break
      this.add(actor)
      this.writeMatrices(actor)
    }
    for (const part of this.parts) part.uploadAll()
  }

  private add(actor: Actor) {
    const { color } = this
    const { book } = actor.place
    const part = this.cases[actor.binding]
    // A very wide book touches the back of the bookcase.
    const width = Math.min(book.widthMm, tokens['size.board-depth'] - tokens['size.setback'] - 8)
    const variation = book.variation / 10_000
    actor.index = part.add()
    part.sizes.setXYZ(actor.index, book.thicknessMm, book.heightMm, width)
    part.mesh.setColorAt(actor.index, clothColor(book, color))
    this.writePictures(actor)

    const board = BOARD_MM[actor.binding]
    const overhang = OVERHANG_MM[actor.binding]
    actor.pageIndex = this.pages.add()
    const spine = CURVE[actor.binding] * book.thicknessMm + 1
    this.pages.sizes.setXYZ(actor.pageIndex, book.thicknessMm - 2 * board, book.heightMm - 2 * overhang, width - overhang - spine)
    this.pages.traits.setXYZW(actor.pageIndex, variation, 0, 0, 0)

    const ribbon = ribbonColor(book, color)
    actor.ribbonIndex = ribbon ? this.ribbons.add() : -1
    if (ribbon) {
      this.ribbons.sizes.setXYZ(actor.ribbonIndex, Math.min(tokens['size.ribbon'], book.thicknessMm * 0.5), ribbonLength(book), 1)
      this.ribbons.mesh.setColorAt(actor.ribbonIndex, ribbon)
    }
    this.writeTraits(actor)
  }

  writeTraits(actor: Actor) {
    const { book, area } = actor.place
    // The furniture cuts only the books on its boards, and the ones that come from a hidden board or go there.
    const isCut = actor.mode === 'flight' && actor.isCut
    const isOnBoard = actor.mode === 'shelf' || (actor.mode === 'flight' && (!actor.isLeaving || actor.isInGap) && actor.pose.z < 20)
    const number = isCut ? AREAS.indexOf(actor.cutArea) + CUT : actor.isInDrawer ? DRAWER : isOnBoard ? AREAS.indexOf(area) : FREE
    const variation = book.variation / 10_000
    this.cases[actor.binding].traits.setXYZW(actor.index, variation, wearOf(book), isGilded(book) ? 1 : 0, number + (actor.hasFocus ? FOCUS : 0))
    this.pages.traits.setW(actor.pageIndex, number)
    if (actor.ribbonIndex >= 0) this.ribbons.traits.setXYZW(actor.ribbonIndex, HEAD_STIFFNESS, actor.ribbon.value, -Math.sin(actor.pose.tip), number)
  }

  /** The places of the text and of the cover in their textures. */
  writePictures(actor: Actor) {
    const { book } = actor.place
    const part = this.cases[actor.binding]
    const text = this.atlas.find(book)
    if (text) part.rects.setXYZW(actor.index, ...text.rect)
    this.covers.request(book)
    const cover = actor.picture === null ? null : this.covers.cell(actor.picture)
    if (cover) part.covers.setXYZW(actor.index, ...cover.rect)
    this.writeShares(actor)
  }

  writeShares(actor: Actor) {
    const { book } = actor.place
    const hasText = this.atlas.find(book)?.isPainted === true
    this.cases[actor.binding].shares.setXY(actor.index, actor.picture !== null && this.covers.cell(actor.picture) ? 1 : 0, hasText ? actor.text.value : 0)
  }

  writeMatrices(actor: Actor) {
    const { place, binding, pose } = actor
    const { book } = place
    const size = actor.isAway ? 0 : 1
    writePose(this.cases[binding].mesh.instanceMatrix.array, actor.index, pose, size, 0, 0, 0)
    writePose(this.pages.mesh.instanceMatrix.array, actor.pageIndex, pose, size, BOARD_MM[binding], OVERHANG_MM[binding], -CURVE[binding] * book.thicknessMm - 1)
    if (actor.ribbonIndex >= 0) {
      writePose(this.ribbons.mesh.instanceMatrix.array, actor.ribbonIndex, pose, size, ribbonPlace(book), book.heightMm, 0)
    }
  }

  uploadPictures() {
    for (const part of Object.values(this.cases)) part.upload(part.rects, part.covers, part.shares)
  }

  uploadTraits() {
    for (const part of this.parts) part.upload(part.traits, part.shares)
  }

  uploadMatrices() {
    for (const part of this.parts) part.upload(part.mesh.instanceMatrix)
  }

  /** The distance along the ray to a book, or `Infinity`. */
  distanceTo(actor: Actor, ray: Ray): number {
    return hit(this.matricesOf(actor), actor.index * 16, ray, actor.place.book)
  }

  /** The matrix and the size of the cover that the graphics card draws. */
  drawnOf(actor: Actor): { matrix: number[]; size: [number, number, number]; cut: number } {
    const { sizes, traits } = this.cases[actor.binding]
    return {
      // The number of the area that cuts the book, or `FREE`.
      cut: traits.getW(actor.index) & 3,
      matrix: Array.from(this.matricesOf(actor).slice(actor.index * 16, actor.index * 16 + 16)),
      size: [sizes.getX(actor.index), sizes.getY(actor.index), sizes.getZ(actor.index)],
    }
  }

  /** Draws the frames without some books, or with all of them again, for the tests. */
  hide(actors: readonly Actor[], isHidden: boolean) {
    for (const actor of actors) {
      const { isAway } = actor
      actor.isAway = isHidden || isAway
      this.writeMatrices(actor)
      actor.isAway = isAway
    }
    this.uploadMatrices()
  }

  private matricesOf(actor: Actor) {
    return this.cases[actor.binding].mesh.instanceMatrix.array
  }

  dispose() {
    for (const part of this.parts) {
      part.mesh.geometry.dispose()
      part.mesh.dispose()
    }
  }
}

/** The place of the ribbon on the head of the spine. */
export function ribbonPlace(book: BookView): number {
  const width = Math.min(tokens['size.ribbon'], book.thicknessMm * 0.5)
  return (book.thicknessMm - width) * (0.5 + (chance(book, 8) - 0.5) * 0.3)
}

/** The distance along the ray to the box of a book, or `Infinity`. */
function hit(m: ArrayLike<number>, at: number, ray: Ray, book: BookView): number {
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
    const low = axis === 2 ? -book.widthMm : 0
    const high = axis === 0 ? book.thicknessMm : axis === 1 ? book.heightMm : 0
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
const RIBBON = { across: 60, depth: 40, curl: 4, end: 4 }

/** The shader makes the book from the size of the instance, see `bookMaterial.ts`. */
export function setBookReach(mesh: InstancedMesh, sizes: InstancedBufferAttribute, traits: InstancedBufferAttribute, { uClip }: BookUniforms) {
  setReach(mesh, {
    looks: ['atlasRect', 'coverRect', 'shares'],
    boxOf: (_, index, box) => {
      const [width, height, depth] = [sizes.getX(index), sizes.getY(index), sizes.getZ(index)]
      box.min.set(-BANDS_MM, -BANDS_MM, -depth - BANDS_MM)
      box.max.set(width + BANDS_MM, height + BANDS_MM, BANDS_MM)
      // A ribbon hangs down from its origin, and it has no depth.
      if (depth > 1) return
      const [across, out] = [Math.abs(traits.getY(index)) * RIBBON.across, Math.abs(traits.getZ(index)) * RIBBON.depth + RIBBON.curl]
      box.min.set(-across - 1, -height - RIBBON.end, -out)
      box.max.set(width + across + 1, 1, out)
    },
    rangeOf: (_, index) => {
      // A book that flies to a hidden board, or through the room, isn't cut at its own height.
      const area = traits.getW(index) & (CUT + DRAWER)
      const { value: clip } = uClip
      return area === 0 ? [clip[0], clip[1]] : area === 1 ? [clip[2], clip[3]] : null
    },
  })
}
