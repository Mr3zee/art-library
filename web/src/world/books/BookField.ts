import type { BookView, PlacedBookView } from 'art-library-client'
import { Color, Group, InstancedBufferAttribute, InstancedMesh, type BufferGeometry, type Ray } from 'three'
import { tokens } from '../../design/design.ts'
import type { Materials } from '../materials/materials.ts'
import { Spring, type Motor } from '../springs.ts'
import { bindingOf, chance, clothColor, depthOf, ribbonColor, ribbonLength, wearOf, weightOf } from './bookStyle.ts'
import { BOARD_MM, createCase, createPages, createRibbon, CURVE, OVERHANG_MM, type Binding } from './caseGeometry.ts'
import { isGilded } from './paintSpine.ts'
import type { SpineAtlas } from './SpineAtlas.ts'

export type Area = 'bookcase' | 'cart'
const AREAS = ['bookcase', 'cart'] as const
const BINDINGS = ['CLOTH', 'PAPER', 'LEATHER'] as const

/** A book on a board. */
export interface Place {
  book: BookView
  placed: PlacedBookView
  area: Area
  /** The number of the board from the top of the furniture. */
  board: number
  /** The left edge of the foot in the room. */
  x: number
}

/** The space where the boards of one piece of furniture are visible. */
export interface Opening {
  top: number
  bottom: number
  row: number
}

const CAPACITY = 1536
const RADIANS = Math.PI / 180

/** A book near the view, with its small motions. */
class Actor {
  place: Place
  binding: Binding
  index = 0
  pageIndex = 0
  ribbonIndex = -1
  isAway = false
  readonly rest: number
  readonly tip: Spring
  readonly pull: Spring
  readonly lean: Spring
  readonly x: Spring

  constructor(place: Place) {
    const { book } = place
    const weight = weightOf(book)
    const effect = tokens['motion.weight']
    this.place = place
    this.binding = bindingOf(book)
    this.rest = -depthOf(book)
    this.tip = new Spring(0, 0.0002, tokens['motion.pull'], weight, effect)
    this.pull = new Spring(this.rest, 0.01, tokens['motion.pull'], weight, effect)
    this.lean = new Spring(place.placed.leanDegrees * RADIANS, 0.0001, tokens['motion.swing'], weight, effect)
    this.x = new Spring(place.x, 0.01, tokens['motion.settle'], weight, effect)
  }

  step(seconds: number): boolean {
    const isTipping = this.tip.step(seconds)
    const isPulled = this.pull.step(seconds)
    const isLeaning = this.lean.step(seconds)
    const isSliding = this.x.step(seconds)
    return isTipping || isPulled || isLeaning || isSliding
  }
}

/** The instances of one part of the books. */
class Part {
  readonly mesh: InstancedMesh
  readonly sizes = new InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3)
  readonly traits = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4)
  readonly rects = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4)

  constructor(geometry: BufferGeometry, material: InstancedMesh['material'], shadow: InstancedMesh['customDepthMaterial']) {
    this.mesh = new InstancedMesh(geometry, material, CAPACITY)
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    this.mesh.castShadow = true
    this.mesh.receiveShadow = true
    this.mesh.customDepthMaterial = shadow
    this.mesh.setColorAt(0, new Color(1, 1, 1))
    geometry.setAttribute('bookSize', this.sizes)
    geometry.setAttribute('traits', this.traits)
    geometry.setAttribute('atlasRect', this.rects)
  }

  add(): number {
    return this.mesh.count++
  }

  upload() {
    const { count } = this.mesh
    for (const attribute of [this.mesh.instanceMatrix, this.mesh.instanceColor, this.sizes, this.traits, this.rects]) {
      if (!attribute) continue
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0, count * attribute.itemSize)
      attribute.needsUpdate = true
    }
  }
}

/**
 * All books on the boards. Each part of the books is one draw call, and only the books near the view are in it. The
 * books move without React.
 */
export class BookField {
  readonly group = new Group()
  private readonly motor: Motor
  private readonly atlas: SpineAtlas
  private readonly covers: Record<Binding, Part>
  private readonly pages: Part
  private readonly ribbons: Part
  private readonly materials: Materials
  /** Called when a book moved, because its shadow moved too. */
  onChange: () => void = () => undefined

  private boards: Record<Area, Place[][]> = { bookcase: [], cart: [] }
  private openings: Record<Area, Opening> = {
    bookcase: { top: 0, bottom: 0, row: 1 },
    cart: { top: 0, bottom: 0, row: 1 },
  }
  private readonly scrolls: Record<Area, number> = { bookcase: 0, cart: 0 }
  private readonly windows: Record<Area, [number, number]> = { bookcase: [0, -1], cart: [0, -1] }
  private actors = new Map<string, Actor>()
  private readonly moving = new Set<Actor>()
  private hoveredId: string | null = null
  private awayId: string | null = null

  constructor(materials: Materials, atlas: SpineAtlas, motor: Motor) {
    this.materials = materials
    this.atlas = atlas
    this.motor = motor
    const part = (geometry: BufferGeometry, material: InstancedMesh['material']) => {
      const created = new Part(geometry, material, materials.bookShadow)
      this.group.add(created.mesh)
      return created
    }
    this.covers = {
      CLOTH: part(createCase('CLOTH', 'whole'), materials.cover.CLOTH),
      PAPER: part(createCase('PAPER', 'whole'), materials.cover.PAPER),
      LEATHER: part(createCase('LEATHER', 'whole'), materials.cover.LEATHER),
    }
    this.pages = part(createPages(), materials.pages)
    this.ribbons = part(createRibbon(), materials.ribbon)
  }

  /** Puts the books on the boards. A book that is still near the view keeps its motion. */
  arrange(boards: Record<Area, Place[][]>, openings: Record<Area, Opening>, density: number, tallestMm: number) {
    this.boards = boards
    this.openings = openings
    let fullest = 0
    for (const area of AREAS) {
      const { top, bottom, row } = openings[area]
      const sums = boards[area].map((places) => places.reduce((sum, { book }) => sum + book.thicknessMm + 2, 0))
      const count = Math.ceil((top - bottom) / row) + 3
      let largest = 0
      for (let first = 0; first < sums.length; first++) {
        largest = Math.max(largest, sums.slice(first, first + count).reduce((sum, each) => sum + each, 0))
      }
      fullest += largest
    }
    this.atlas.prepare(density, tallestMm, fullest)
    const { book } = this.materials
    book.uAtlas.value = this.atlas.texture
    book.uAtlasTexel.value = [1 / this.atlas.size.width, 1 / this.atlas.size.height]
    book.uSpace.value = openings.bookcase.row - tokens['size.plank']
    book.uClip.value = [openings.bookcase.bottom, openings.bookcase.top, openings.cart.bottom, openings.cart.top]
    for (const area of AREAS) this.windows[area] = this.windowOf(area)
    this.mount()
  }

  scroll(area: Area, position: number) {
    if (this.scrolls[area] === position) return
    this.scrolls[area] = position
    const [first, last] = this.windowOf(area)
    const window = this.windows[area]
    if (first !== window[0] || last !== window[1]) {
      this.windows[area] = [first, last]
      this.mount()
      return
    }
    for (const actor of this.actors.values()) if (actor.place.area === area) this.writeMatrices(actor)
    this.uploadMatrices()
  }

  /** The visible boards, and one more at each end for a fast scroll. */
  private windowOf(area: Area): [number, number] {
    const { top, bottom, row } = this.openings[area]
    const first = Math.floor(this.scrolls[area] / row + 0.001) - 1
    return [Math.max(0, first), Math.ceil((this.scrolls[area] + top - bottom) / row - 0.001)]
  }

  /** Fills the instances again with the books near the view. */
  private mount() {
    const before = this.actors
    this.actors = new Map()
    this.moving.clear()
    const parts = [...Object.values(this.covers), this.pages, this.ribbons]
    for (const part of parts) part.mesh.count = 0
    this.atlas.nextSet()
    const color = new Color()
    for (const area of AREAS) {
      const [first, last] = this.windows[area]
      for (const place of this.boards[area].slice(first, last + 1).flat()) {
        if (this.pages.mesh.count >= CAPACITY) break
        const { itemId } = place.book
        const known = before.get(itemId)
        const actor = known?.place.book === place.book && known.place.area === area && known.place.board === place.board ? known : new Actor(place)
        if (actor === known) {
          actor.place = place
          // A new size of the window isn't a motion of the book.
          actor.x.jump(place.x)
        }
        actor.isAway = itemId === this.awayId
        this.actors.set(itemId, actor)
        this.addInstances(actor, color)
        this.writeMatrices(actor)
        if (!actor.tip.isAtRest || !actor.pull.isAtRest || !actor.lean.isAtRest) this.moving.add(actor)
      }
    }
    this.relax()
    for (const part of parts) part.upload()
    if (this.moving.size > 0) this.motor.start(this.step)
    if (this.atlas.hasWork) this.motor.start(this.paint)
    this.onChange()
  }

  private addInstances(actor: Actor, color: Color) {
    const { book, area } = actor.place
    const cover = this.covers[actor.binding]
    // A very wide book touches the back of the bookcase.
    const width = Math.min(book.widthMm, tokens['size.board-depth'] - tokens['size.setback'] - 8)
    const areaNumber = AREAS.indexOf(area)
    const variation = book.variation / 10_000
    actor.index = cover.add()
    cover.sizes.setXYZ(actor.index, book.thicknessMm, book.heightMm, width)
    cover.traits.setXYZW(actor.index, variation, wearOf(book), isGilded(book) ? 1 : 0, areaNumber)
    cover.mesh.setColorAt(actor.index, clothColor(book, color))
    this.writeRect(actor)

    const board = BOARD_MM[actor.binding]
    const overhang = OVERHANG_MM[actor.binding]
    actor.pageIndex = this.pages.add()
    const spine = CURVE[actor.binding] * book.thicknessMm + 1
    this.pages.sizes.setXYZ(actor.pageIndex, book.thicknessMm - 2 * board, book.heightMm - 2 * overhang, width - overhang - spine)
    this.pages.traits.setXYZW(actor.pageIndex, variation, 0, 0, areaNumber)

    const ribbon = ribbonColor(book, color)
    actor.ribbonIndex = ribbon ? this.ribbons.add() : -1
    if (ribbon) {
      this.ribbons.sizes.setXYZ(actor.ribbonIndex, Math.min(tokens['size.ribbon'], book.thicknessMm * 0.5), ribbonLength(book), 1)
      this.ribbons.traits.setXYZW(actor.ribbonIndex, variation, 0, 0, areaNumber)
      this.ribbons.mesh.setColorAt(actor.ribbonIndex, ribbon)
    }
  }

  private writeRect(actor: Actor) {
    const cell = this.atlas.request(actor.place.book)
    const [x, y, width, height] = cell?.isPainted ? cell.rect : [0, 0, 0, 0]
    this.covers[actor.binding].rects.setXYZW(actor.index, x, y, width, height)
  }

  /** Draws some of the missing texts in each frame. */
  private readonly paint = (): boolean => {
    if (this.atlas.paint()) {
      for (const actor of this.actors.values()) this.writeRect(actor)
      for (const part of Object.values(this.covers)) part.upload()
    }
    return this.atlas.hasWork
  }

  /** Draws all missing texts now, for the first frame. */
  paintAll() {
    this.atlas.paint(Infinity)
    this.paint()
    for (const actor of this.actors.values()) this.writeRect(actor)
    for (const part of Object.values(this.covers)) part.upload()
  }

  repaint() {
    this.atlas.repaint()
    this.motor.start(this.paint)
  }

  /** The height of the board under a book. */
  private floorOf({ area, board }: Place): number {
    const { top, row } = this.openings[area]
    return top - (board + 1) * row + tokens['size.plank'] + this.scrolls[area]
  }

  private writeMatrices(actor: Actor) {
    const { place, binding } = actor
    const { book } = place
    const y = this.floorOf(place)
    const cover = this.covers[binding].mesh.instanceMatrix.array
    const board = BOARD_MM[binding]
    write(cover, actor.index, actor, y, 0, 0, 0)
    write(this.pages.mesh.instanceMatrix.array, actor.pageIndex, actor, y, board, OVERHANG_MM[binding], -CURVE[binding] * book.thicknessMm - 1)
    if (actor.ribbonIndex >= 0) {
      const width = Math.min(tokens['size.ribbon'], book.thicknessMm * 0.5)
      const x = (book.thicknessMm - width) * (0.5 + (chance(book, 8) - 0.5) * 0.3)
      write(this.ribbons.mesh.instanceMatrix.array, actor.ribbonIndex, actor, y, x, book.heightMm, 0)
    }
  }

  private uploadMatrices() {
    for (const part of [...Object.values(this.covers), this.pages, this.ribbons]) {
      const { instanceMatrix, count } = part.mesh
      instanceMatrix.clearUpdateRanges()
      instanceMatrix.addUpdateRange(0, count * 16)
      instanceMatrix.needsUpdate = true
    }
    this.onChange()
  }

  private readonly step = (seconds: number): boolean => {
    for (const actor of this.moving) {
      if (!actor.step(seconds)) this.moving.delete(actor)
      this.writeMatrices(actor)
    }
    this.uploadMatrices()
    return this.moving.size > 0
  }

  private wake(actor: Actor) {
    this.moving.add(actor)
    this.motor.start(this.step)
  }

  /** A finger pulls the head of the book under the pointer. The book stops at the board above. */
  hover(itemId: string | null) {
    if (this.hoveredId === itemId) return
    for (const [id, isHovered] of [[this.hoveredId, false], [itemId, true]] as const) {
      const actor = id === null ? undefined : this.actors.get(id)
      if (!actor) continue
      const { book } = actor.place
      const space = this.openings[actor.place.area].row - tokens['size.plank'] - book.heightMm - 2
      const most = Math.max(0.02, Math.atan2(space, Math.min(book.widthMm, tokens['size.board-depth'])))
      actor.tip.target = isHovered ? Math.min(tokens['motion.tip'] * RADIANS, most) : 0
      actor.pull.target = actor.rest + (isHovered ? 9 : 0)
      this.wake(actor)
    }
    this.hoveredId = itemId
  }

  /** The reader has the book, so its place is empty. Its neighbors lean into the gap. */
  setAway(itemId: string | null) {
    const before = this.awayId === null ? undefined : this.actors.get(this.awayId)
    this.awayId = itemId
    if (before) {
      before.isAway = false
      before.tip.jump(0)
      before.pull.jump(before.rest)
      this.wake(before)
      this.pushNeighbors(before)
    }
    const actor = itemId === null ? undefined : this.actors.get(itemId)
    if (actor) {
      actor.isAway = true
      this.wake(actor)
    }
    this.relax()
  }

  private neighbor(actor: Actor, step: number): Actor | undefined {
    const { area, board, book } = actor.place
    const places = this.boards[area][board] ?? []
    const other = places[places.findIndex((each) => each.book.itemId === book.itemId) + step]
    return other && this.actors.get(other.book.itemId)
  }

  private relax() {
    const away = this.awayId === null ? undefined : this.actors.get(this.awayId)
    const targets = new Map<Actor, number>()
    if (away) {
      for (const [step, share, room] of [[1, 1, 0.7], [-1, -1 / 3, 0.2]] as const) {
        const other = this.neighbor(away, step)
        if (!other || other.place.placed.leanDegrees > 0) continue
        const widest = Math.asin(Math.min(1, away.place.book.thicknessMm / other.place.book.heightMm))
        targets.set(other, Math.sign(share) * Math.min(tokens['motion.relax'] * RADIANS * Math.abs(share), widest * room))
      }
    }
    for (const actor of this.actors.values()) {
      const target = actor.place.placed.leanDegrees * RADIANS + (targets.get(actor) ?? 0)
      if (actor.lean.target === target) continue
      actor.lean.target = target
      this.wake(actor)
    }
  }

  /** A heavy book that comes back pushes its neighbors more. */
  private pushNeighbors(landed: Actor) {
    const strength = tokens['motion.push'] * RADIANS * (0.5 + 1.4 * weightOf(landed.place.book)) * PUSH_SPEED
    for (const step of [-3, -2, -1, 1, 2, 3]) {
      const other = this.neighbor(landed, step)
      if (!other) continue
      other.lean.push((-Math.sign(step) * strength) / Math.abs(step))
      this.wake(other)
    }
  }

  /** Where the book is now, for the start and the end of a pull-out. */
  poseOf(itemId: string): { x: number; y: number; z: number; tip: number; lean: number } | null {
    for (const area of AREAS) {
      for (const places of this.boards[area]) {
        const place = places.find(({ book }) => book.itemId === itemId)
        if (!place) continue
        const actor = this.actors.get(itemId)
        return {
          x: place.x,
          y: this.floorOf(place),
          z: actor?.pull.value ?? -depthOf(place.book),
          tip: actor?.tip.value ?? 0,
          lean: actor?.lean.value ?? place.placed.leanDegrees * RADIANS,
        }
      }
    }
    return null
  }

  bookOf(itemId: string): BookView | undefined {
    return this.actors.get(itemId)?.place.book
  }

  /** The nearest book that a ray hits. */
  pick(ray: Ray): Place | null {
    let nearest = Infinity
    let found: Place | null = null
    for (const actor of this.actors.values()) {
      if (actor.isAway) continue
      const { place, binding } = actor
      const distance = hit(this.covers[binding].mesh.instanceMatrix.array, actor.index * 16, ray, place.book)
      if (distance >= nearest) continue
      const y = ray.origin.y + ray.direction.y * distance
      const { top, bottom } = this.openings[place.area]
      if (y < bottom || y > top) continue
      nearest = distance
      found = place
    }
    return found
  }

  /** The books near the view with their places, for the tests. */
  get visible(): { place: Place; matrix: ArrayLike<number> }[] {
    return [...this.actors.values()].map((actor) => ({
      place: actor.place,
      matrix: this.covers[actor.binding].mesh.instanceMatrix.array.slice(actor.index * 16, actor.index * 16 + 16),
    }))
  }

  dispose() {
    this.motor.stop(this.step)
    this.motor.stop(this.paint)
    for (const part of [...Object.values(this.covers), this.pages, this.ribbons]) {
      part.mesh.geometry.dispose()
      part.mesh.dispose()
    }
  }

  static readonly bindings = BINDINGS
}

/** The start speed of a swing that goes about one degree far. */
const PUSH_SPEED = 18

/**
 * Writes the matrix of a part: the book tips around the front edge of its foot, leans around the left one, and
 * [dx, dy, dz] is the place of the part in the book.
 */
function write(array: { [index: number]: number }, index: number, actor: Actor, y: number, dx: number, dy: number, dz: number) {
  const at = index * 16
  const size = actor.isAway ? 0 : 1
  const ct = Math.cos(actor.tip.value)
  const st = Math.sin(actor.tip.value)
  const cl = Math.cos(actor.lean.value)
  const sl = Math.sin(actor.lean.value)
  array[at] = cl * size
  array[at + 1] = sl * size
  array[at + 2] = 0
  array[at + 4] = -sl * ct * size
  array[at + 5] = cl * ct * size
  array[at + 6] = st * size
  array[at + 8] = sl * st * size
  array[at + 9] = -cl * st * size
  array[at + 10] = ct * size
  array[at + 12] = actor.x.value + cl * dx - sl * ct * dy + sl * st * dz
  array[at + 13] = y + sl * dx + cl * ct * dy - cl * st * dz
  array[at + 14] = actor.pull.value + st * dy + ct * dz
  array[at + 15] = 1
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
