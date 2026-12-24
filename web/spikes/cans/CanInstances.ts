import type { BookView } from 'art-library-client'
import { Color, Group, InstancedBufferAttribute, InstancedMesh, type BufferGeometry, type Ray } from 'three'
import { DRAW_ORDER } from '../../src/world/drawOrder.ts'
import type { Materials } from '../../src/world/materials/materials.ts'
import type { Actor } from '../../src/world/books/Actor.ts'
import { AREAS } from '../../src/world/books/Boards.ts'
import { clothColor, ribbonColor, wearOf } from '../../src/world/books/bookStyle.ts'
import type { CoverShelf } from '../../src/world/books/CoverShelf.ts'
import { writePose } from '../../src/world/books/pose.ts'
import type { SpineAtlas } from '../../src/world/books/SpineAtlas.ts'
import { createCan, createCase, createFin, createSeriesCase, createShade } from './canGeometry.ts'
import { OPTIONS } from './options.ts'

const CAPACITY = 1024
export const HEAD_STIFFNESS = 2
const FREE = 2
const DRAWER = 3
const FOCUS = 4
const CUT = 8
/** The library puts a separator after every six cans, see section 3 of `docs/media-rooms.md`. */
const GROUP = 6
const FIN_MM = { thickness: 3, height: 126, depth: 176 }
const STACK = 8
/** The case of a series with three seasons is as wide as three cans. */
const IN_CASE = 3
/** The place of the open case in front of the reader, and the thickness of a can in it. */
const OPEN = { x: 380, y: 190, z: 170, thickness: 18 }
const CAN_MM = 184
const CAN_THICK_MM = 22
const MIDDLE_MM = 690

/** The parts of all cans near the view: one draw call. */
class Part {
  readonly mesh: InstancedMesh
  readonly sizes = new InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3)
  readonly traits = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4)
  readonly rects = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4)
  readonly covers = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4)
  readonly shares = new InstancedBufferAttribute(new Float32Array(CAPACITY * 2), 2)

  constructor(geometry: BufferGeometry, material: InstancedMesh['material'], shadow: InstancedMesh['customDepthMaterial']) {
    this.mesh = new InstancedMesh(geometry, material, CAPACITY)
    this.mesh.count = 0
    this.mesh.renderOrder = DRAW_ORDER.books
    this.mesh.frustumCulled = false
    this.mesh.castShadow = true
    this.mesh.receiveShadow = true
    if (shadow) this.mesh.customDepthMaterial = shadow
    this.mesh.setColorAt(0, new Color(1, 1, 1))
    for (const [name, attribute] of [['bookSize', this.sizes], ['traits', this.traits], ['atlasRect', this.rects], ['coverRect', this.covers], ['shares', this.shares]] as const) geometry.setAttribute(name, attribute)
  }

  upload(...attributes: (InstancedBufferAttribute | null)[]) {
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

/** The mesh is only in the picture of the shadows. */
function onlyShadow({ mesh }: Part) {
  const all = mesh.geometry.index?.count ?? 0
  mesh.onBeforeRender = () => { mesh.geometry.setDrawRange(0, 0) }
  mesh.onAfterRender = () => { mesh.geometry.setDrawRange(0, all) }
}

interface Extra {
  /** The separator on the left side of this can, or -1. */
  fin: number
  /** The can is a part of a stack: the can at the left end of its place, and the height in the stack. */
  stack: { lead: Actor; up: number } | null
  /** The first can of a group has the shadow of the group. */
  row: { index: number; width: number } | null
  /** The can isn't drawn, because a case is at its place. The first one has the case. */
  isInCase: boolean
  box: { index: number; width: number } | null
}

/** The cans near the view on the graphics card. It has the form of `BookInstances`, so the real `BookField` moves them. */
export class BookInstances {
  readonly group = new Group()
  private readonly atlas: SpineAtlas
  private readonly covers: CoverShelf
  private readonly cans: Part
  private readonly fins: Part
  private readonly boxes: Part
  private readonly shades: Part | null
  private readonly parts: Part[]
  private readonly extras = new Map<Actor, Extra>()
  private readonly color = new Color()

  constructor(materials: Materials, atlas: SpineAtlas, covers: CoverShelf) {
    this.atlas = atlas
    this.covers = covers
    const material = materials.cover.PAPER
    this.cans = new Part(createCan(), material, materials.bookShadow)
    this.fins = new Part(createFin(), material, materials.bookShadow)
    this.shades = OPTIONS.shadow === 'light' || OPTIONS.shadow === 'row' ? new Part(createShade(), material, materials.bookShadow) : null
    this.boxes = new Part(createSeriesCase(), material, materials.bookShadow)
    this.boxes.mesh.name = 'cases'
    this.cans.mesh.name = 'cans'
    this.fins.mesh.name = 'fins'
    if (OPTIONS.shadow !== 'each') this.cans.mesh.castShadow = false
    if (OPTIONS.shadow === 'none') this.fins.mesh.castShadow = false
    if (this.shades) onlyShadow(this.shades)
    this.parts = [this.cans, this.boxes, this.fins, ...(this.shades ? [this.shades] : [])]
    for (const { mesh } of this.parts) this.group.add(mesh)
    if (OPTIONS.open > 0) this.showOpenCase(materials)
  }

  /** The cans of an open case with their complete mesh. They don't move. */
  private showOpenCase(materials: Materials) {
    const part = new Part(createCase('PAPER', 'whole'), materials.cover.PAPER, materials.bookShadow)
    this.group.add(part.mesh)
    const thickness = Math.min(OPEN.thickness, 360 / OPTIONS.open)
    for (let index = 0; index < OPTIONS.open; index++) {
      part.mesh.count++
      part.sizes.setXYZ(index, thickness, CAN_MM, CAN_MM)
      part.traits.setXYZW(index, index / 20, 0, 0, FREE)
      part.mesh.setColorAt(index, this.color.set('#5a2622'))
      writePose(part.mesh.instanceMatrix.array, index, { x: OPEN.x + index * (thickness + 0.5), y: OPEN.y, z: OPEN.z, tip: 0, lean: 0, yaw: 0, size: 1 }, 1, 0, 0, 0)
    }
    part.uploadAll()
  }

  fill(actors: Iterable<Actor>) {
    for (const part of this.parts) part.mesh.count = 0
    this.extras.clear()
    const all = [...actors].slice(0, CAPACITY)
    this.findGroups(all)
    if (OPTIONS.order === 'middle') all.sort((a, b) => Math.abs(a.place.x - MIDDLE_MM) - Math.abs(b.place.x - MIDDLE_MM))
    for (const actor of all) {
      this.add(actor)
      this.writeMatrices(actor)
    }
    for (const part of this.parts) part.uploadAll()
  }

  /** Finds the groups between two separators, and the stacks. */
  private findGroups(actors: readonly Actor[]) {
    const boards = new Map<string, Actor[]>()
    for (const actor of actors) {
      this.extras.set(actor, { fin: -1, stack: null, row: null, isInCase: false, box: null })
      const { row, area, board } = actor.place
      const key = [area, row, board].join()
      const list = boards.get(key)
      if (list) list.push(actor)
      else boards.set(key, [actor])
    }
    for (const list of boards.values()) {
      list.sort((a, b) => a.place.x - b.place.x)
      const lying = Math.min(OPTIONS.stacks * STACK, Math.floor(list.length / STACK) * STACK)
      for (let index = 0; index < list.length; index++) {
        const extra = this.extras.get(list[index] as Actor)
        if (!extra) continue
        if (index < lying) {
          const lead = list[index - (index % STACK)] as Actor
          let up = 0
          for (let below = index - (index % STACK); below < index; below++) up += list[below]?.place.book.thicknessMm ?? 0
          extra.stack = { lead, up }
          continue
        }
        const inGroup = (index - lying) % GROUP
        const last = list[index + IN_CASE - 1]
        if (inGroup < IN_CASE && index - lying < OPTIONS.cases * GROUP) {
          extra.isInCase = true
          if (inGroup === 0 && last) extra.box = { index: this.boxes.mesh.count++, width: last.place.x + last.place.book.thicknessMm - (list[index] as Actor).place.x }
        }
        if (inGroup > 0) continue
        if (index > 0 && OPTIONS.fins) extra.fin = this.fins.mesh.count++
        if (OPTIONS.shadow === 'row' && this.shades) {
          const last = list[Math.min(list.length, index + GROUP) - 1] as Actor
          extra.row = { index: this.shades.mesh.count++, width: last.place.x + last.place.book.thicknessMm - (list[index] as Actor).place.x }
        }
      }
    }
    if (OPTIONS.shadow !== 'row' || !this.shades) return
    for (const extra of this.extras.values()) if (extra.stack) extra.row = { index: this.shades.mesh.count++, width: CAN_THICK_MM }
  }

  private add(actor: Actor) {
    const { cans, fins, shades, color } = this
    const { book } = actor.place
    actor.index = cans.mesh.count++
    actor.pageIndex = -1
    actor.ribbonIndex = -1
    cans.sizes.setXYZ(actor.index, book.thicknessMm, CAN_MM, CAN_MM)
    cans.mesh.setColorAt(actor.index, clothColor(book, color))
    const extra = this.extras.get(actor)
    if (extra && extra.fin >= 0) {
      fins.sizes.setXYZ(extra.fin, FIN_MM.thickness, FIN_MM.height, FIN_MM.depth)
      fins.mesh.setColorAt(extra.fin, color.set('#efe3c4'))
    }
    if (shades) {
      if (OPTIONS.shadow === 'light') {
        shades.mesh.count = cans.mesh.count
        shades.sizes.setXYZ(actor.index, book.thicknessMm, CAN_MM, CAN_MM)
      } else if (extra?.row) shades.sizes.setXYZ(extra.row.index, extra.row.width, CAN_MM, CAN_MM)
    }
    if (extra?.box) {
      this.boxes.sizes.setXYZ(extra.box.index, extra.box.width, 200, 196)
      this.boxes.mesh.setColorAt(extra.box.index, clothColor(book, color))
    }
    this.writePictures(actor)
    this.writeTraits(actor)
  }

  writeTraits(actor: Actor) {
    const { book, area } = actor.place
    const isCut = actor.mode === 'flight' && actor.isCut
    const isOnBoard = actor.mode === 'shelf' || (actor.mode === 'flight' && (!actor.isLeaving || actor.isInGap) && actor.pose.z < 20)
    const number = isCut ? AREAS.indexOf(actor.cutArea) + CUT : actor.isInDrawer ? DRAWER : isOnBoard ? AREAS.indexOf(area) : FREE
    const variation = book.variation / 10_000
    const tape = ribbonColor(book, this.color)
    this.cans.traits.setXYZW(actor.index, variation, wearOf(book), tape ? tape.getHex() + 1 : 0, number + (actor.hasFocus ? FOCUS : 0))
    const extra = this.extras.get(actor)
    if (extra && extra.fin >= 0) this.fins.traits.setXYZW(extra.fin, variation, 0, 0, AREAS.indexOf(area))
    if (extra?.box) this.boxes.traits.setXYZW(extra.box.index, variation, 0, this.cans.traits.getZ(actor.index), number)
    if (this.shades) {
      if (OPTIONS.shadow === 'light') this.shades.traits.setXYZW(actor.index, 0, 0, 0, number)
      else if (extra?.row) this.shades.traits.setXYZW(extra.row.index, 0, 0, 0, number)
    }
  }

  writePictures(actor: Actor) {
    const text = this.atlas.find(actor.place.book)
    if (text) this.cans.rects.setXYZW(actor.index, ...text.rect)
    this.covers.request(actor.place.book)
    const cover = actor.picture === null ? null : this.covers.cell(actor.picture)
    if (cover) this.cans.covers.setXYZW(actor.index, ...cover.rect)
    this.writeShares(actor)
  }

  writeShares(actor: Actor) {
    const hasText = this.atlas.find(actor.place.book)?.isPainted === true
    const box = this.extras.get(actor)?.box
    const cell = this.atlas.find(actor.place.book)
    if (box && cell) {
      this.boxes.rects.setXYZW(box.index, ...cell.rect)
      this.boxes.shares.setXY(box.index, 0, hasText ? 1 : 0)
    }
    this.cans.shares.setXY(actor.index, actor.picture !== null && this.covers.cell(actor.picture) ? 1 : 0, hasText ? actor.text.value : 0)
  }

  writeMatrices(actor: Actor) {
    const { pose } = actor
    const array = this.cans.mesh.instanceMatrix.array
    const extra = this.extras.get(actor)
    const size = actor.isAway || extra?.isInCase ? 0 : 1
    if (extra?.box) writePose(this.boxes.mesh.instanceMatrix.array, extra.box.index, { ...pose, x: actor.place.x, lean: 0 }, 1, 0, 0, 0)
    writePose(array, actor.index, pose, size, 0, 0, 0)
    if (extra?.stack && actor.mode === 'shelf' && pose.z < 5) this.lay(array, actor, extra.stack)
    if (extra && extra.fin >= 0) {
      // The can of the separator can move away. The separator stays at the place of the can.
      const { x } = actor.place
      writePose(this.fins.mesh.instanceMatrix.array, extra.fin, { ...pose, x: x - FIN_MM.thickness / 2, z: -5, lean: 0, yaw: 0, tip: 0, size: 1 }, 1, 0, 0, 0)
    }
    if (this.shades) {
      const shade = this.shades.mesh.instanceMatrix.array
      const at = OPTIONS.shadow === 'light' ? actor.index : extra?.row?.index
      if (at !== undefined) for (let index = 0; index < 16; index++) shade[at * 16 + index] = array[actor.index * 16 + index] ?? 0
    }
  }

  /** Turns a can on its back: its axis looks up, and the band reads from the left to the right. */
  private lay(array: { [index: number]: number }, actor: Actor, { lead, up }: { lead: Actor; up: number }) {
    const matrix = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, lead.place.x + CAN_MM, actor.pose.y + up, actor.pose.z, 1]
    for (const [index, value] of matrix.entries()) array[actor.index * 16 + index] = value
  }

  uploadPictures() { for (const part of [this.cans, this.boxes]) part.upload(part.rects, part.covers, part.shares) }
  uploadTraits() { for (const part of this.parts) part.upload(part.traits, part.shares) }
  uploadMatrices() { for (const part of this.parts) part.upload(part.mesh.instanceMatrix) }

  /** The can has the box of a book of its size. */
  distanceTo(actor: Actor, ray: Ray): number { return hit(this.cans.mesh.instanceMatrix.array, actor.index * 16, ray, actor.place.book) }

  drawnOf(actor: Actor): { matrix: number[]; size: [number, number, number]; cut: number } {
    const { sizes, traits, mesh } = this.cans
    return {
      cut: traits.getW(actor.index) & 3,
      matrix: Array.from(mesh.instanceMatrix.array.slice(actor.index * 16, actor.index * 16 + 16)),
      size: [sizes.getX(actor.index), sizes.getY(actor.index), sizes.getZ(actor.index)],
    }
  }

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
    for (const { mesh } of this.parts) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
  }
}

export function ribbonPlace(book: BookView): number { return book.thicknessMm / 2 }

/** The distance along the ray to the box of a can, or `Infinity`. The same as in `BookInstances.ts`. */
function hit(m: ArrayLike<number>, at: number, ray: Ray, book: BookView): number {
  const { origin, direction } = ray
  const [px, py, pz] = [origin.x - (m[at + 12] ?? 0), origin.y - (m[at + 13] ?? 0), origin.z - (m[at + 14] ?? 0)]
  let [near, far] = [0, Infinity]
  for (let axis = 0; axis < 3; axis++) {
    const [x, y, z] = [m[at + axis * 4] ?? 0, m[at + axis * 4 + 1] ?? 0, m[at + axis * 4 + 2] ?? 0]
    const start = px * x + py * y + pz * z
    const speed = direction.x * x + direction.y * y + direction.z * z
    const low = axis === 2 ? -book.widthMm : 0
    const high = axis === 0 ? book.thicknessMm : axis === 1 ? book.heightMm : 0
    if (Math.abs(speed) < 1e-9) {
      if (start < low || start > high) return Infinity
      continue
    }
    const [a, b] = [(low - start) / speed, (high - start) / speed]
    near = Math.max(near, Math.min(a, b))
    far = Math.min(far, Math.max(a, b))
  }
  return near <= far ? near : Infinity
}
