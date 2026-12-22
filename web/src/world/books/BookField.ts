import type { BookView } from 'art-library-client'
import { Color, Group, InstancedBufferAttribute, InstancedMesh, type BufferGeometry, type Ray } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { Materials } from '../materials/materials.ts'
import type { Motor } from '../springs.ts'
import { Actor, type Area, type Place } from './Actor.ts'
import { chance, clothColor, ribbonColor, ribbonLength, wearOf } from './bookStyle.ts'
import { BOARD_MM, createCase, createPages, createRibbon, CURVE, OVERHANG_MM, type Binding } from './caseGeometry.ts'
import type { CoverShelf } from './CoverShelf.ts'
import { isGilded } from './paintSpine.ts'
import { smooth, writePose, type Pose } from './pose.ts'
import type { SpineAtlas } from './SpineAtlas.ts'

export type { Area, Place } from './Actor.ts'

export const AREAS = ['bookcase', 'cart'] as const

/** The space where the boards of one piece of furniture are visible. */
export interface Opening {
  top: number
  bottom: number
}

/** The books of the library on their boards. */
export interface Arrangement {
  boards: Record<Area, Place[][]>
  openings: Record<Area, Opening>
  /** The book in the hand of the user. */
  heldId: string | null
  /** The shelf that the duster sorted, when this change is a tidy-up. */
  tidyRow: string | null
}

const CAPACITY = 1024
const RADIANS = Math.PI / 180
/** The ribbon of a closed book bends from its upper end. */
export const HEAD_STIFFNESS = 2
/** The number that means "free space" for the shader. */
const FREE = 2
const FOCUS = 4
/** More books than this start at the same moment. */
const MAX_STAGGERED = 24
/** The books of the first load come from this distance. */
const ARRIVAL_MM = 190
/** Texts that are drawn in one frame before the books are visible. */
const ALL = Infinity
/** The start speed of a swing that goes about one degree far. */
const PUSH_SPEED = 18

/** The instances of one part of the books. */
class Part {
  readonly mesh: InstancedMesh
  readonly sizes = new InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3)
  readonly traits = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4)
  readonly rects = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4)
  readonly covers = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4)
  readonly shares = new InstancedBufferAttribute(new Float32Array(CAPACITY), 1)

  constructor(geometry: BufferGeometry, material: InstancedMesh['material'], shadow: InstancedMesh['customDepthMaterial'], hasPictures: boolean) {
    this.mesh = new InstancedMesh(geometry, material, CAPACITY)
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    this.mesh.castShadow = true
    this.mesh.receiveShadow = true
    this.mesh.customDepthMaterial = shadow
    this.mesh.setColorAt(0, new Color(1, 1, 1))
    geometry.setAttribute('bookSize', this.sizes)
    geometry.setAttribute('traits', this.traits)
    if (!hasPictures) return
    geometry.setAttribute('atlasRect', this.rects)
    geometry.setAttribute('coverRect', this.covers)
    geometry.setAttribute('coverShare', this.shares)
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

/**
 * All books of the room. Each part of the books is one draw call, and only the books near the view are in it. The
 * books move without React. A book that changes its place goes there, and a scroll or a new size of the window moves no
 * book.
 */
export class BookField {
  readonly group = new Group()
  private readonly motor: Motor
  private readonly atlas: SpineAtlas
  private readonly covers: CoverShelf
  private readonly cases: Record<Binding, Part>
  private readonly pages: Part
  private readonly ribbons: Part
  private readonly parts: Part[]
  private readonly materials: Materials
  private readonly row: number
  /** Called when a book moved, because its shadow moved too. */
  onChange: () => void = () => undefined
  /** Called when a book from the hand is on its board. */
  onLanded: (itemId: string) => void = () => undefined

  private boards: Record<Area, Place[][]> = { bookcase: [], cart: [] }
  private places = new Map<string, Place>()
  private openings: Record<Area, Opening> = { bookcase: { top: 0, bottom: 0 }, cart: { top: 0, bottom: 0 } }
  private readonly scrolls: Record<Area, number> = { bookcase: 0, cart: 0 }
  private readonly windows: Record<Area, [number, number]> = { bookcase: [0, -1], cart: [0, -1] }
  private actors = new Map<string, Actor>()
  private readonly moving = new Set<Actor>()
  private hasBooks = false
  private hoveredId: string | null = null
  private focusedId: string | null = null
  private heldId: string | null = null
  private awayId: string | null = null
  /** How far the pulled book is out of its gap, from 0 to 1. */
  private openness = 0

  /** @param row the height of a board with its books */
  constructor(materials: Materials, atlas: SpineAtlas, covers: CoverShelf, motor: Motor, row: number) {
    this.materials = materials
    this.atlas = atlas
    this.covers = covers
    this.motor = motor
    this.row = row
    const part = (geometry: BufferGeometry, material: InstancedMesh['material'], hasPictures = false) => {
      const created = new Part(geometry, material, materials.bookShadow, hasPictures)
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
    materials.covers.value = covers.texture
    materials.book.uSpace.value = row - tokens['size.plank']
    covers.onReady = () => {
      this.motor.start(this.paintCovers)
    }
  }

  /** Puts the books on the boards. A book with a new place goes there from its old one. */
  arrange({ boards, openings, heldId, tidyRow }: Arrangement, density: number) {
    const before = this.places
    const isFirst = !this.hasBooks
    this.boards = boards
    this.openings = openings
    this.places = new Map()
    for (const area of AREAS) for (const places of boards[area]) for (const place of places) this.places.set(place.book.itemId, place)
    this.hasBooks ||= this.places.size > 0
    const held = this.heldId
    this.heldId = heldId
    this.prepareTexts(density)
    this.materials.book.uClip.value = [openings.bookcase.bottom, openings.bookcase.top, openings.cart.bottom, openings.cart.top]
    for (const area of AREAS) this.windows[area] = this.windowOf(area)

    const wanted = this.placesNearView()
    const moved: Actor[] = []
    const first: Actor[] = []
    for (const actor of this.actors.values()) {
      const { itemId } = actor.place.book
      const place = this.places.get(itemId)
      wanted.delete(itemId)
      if (!place) {
        if (itemId === heldId) continue
        if (this.isVisible(actor) && !isFirst) actor.fly('leave')
        else this.actors.delete(itemId)
        continue
      }
      if (this.follow(actor, place, itemId === held)) moved.push(actor)
    }
    for (const [itemId, place] of wanted) {
      const old = before.get(itemId)
      const actor = new Actor(place, this.floorOf(place))
      this.actors.set(itemId, actor)
      if (isFirst) {
        // The books on a hidden board are there already. They would slide in front of the furniture.
        if (this.isInView(place)) first.push(actor)
        continue
      }
      if (old && isSamePlace(old, place)) continue
      if (old) {
        // The book comes from a board that isn't near the view, so it starts at the edge.
        actor.pose.x = old.x
        actor.pose.y = this.floorOf({ ...old, board: this.clampBoard(old) })
        moved.push(actor)
      } else {
        actor.pose.z += 220
        actor.pose.y += 40
        actor.fly('arrive')
        actor.isCut = !this.isInView(place)
        this.wake(actor)
      }
    }
    moved.forEach((actor, order) => {
      const old = before.get(actor.place.book.itemId)
      const isTidy = tidyRow !== null && actor.place.row === tidyRow
      actor.fly('move', isTidy ? (Math.min(order, MAX_STAGGERED) * tokens['motion.stagger']) / 1000 : 0, order)
      actor.isCut = !this.isInView(actor.place) || (!!old && !this.isInView(old))
      this.wake(actor)
    })
    // The library arrived: the books slide in, one board after the other, from the left to the right.
    first.sort((a, b) => a.place.board - b.place.board || a.place.x - b.place.x)
    first.forEach((actor, order) => {
      actor.pose.z += ARRIVAL_MM
      actor.fly('arrive', (order / Math.max(1, first.length)) * (tokens['motion.arrival'] / 1000))
      actor.isSilent = true
      this.wake(actor)
    })
    if (heldId !== null && heldId !== held) this.lift(heldId)
    this.mount()
  }

  /** Gives a book its new place. Returns `true` when the book must leave its board for it. */
  private follow(actor: Actor, place: Place, wasHeld: boolean): boolean {
    const old = actor.place
    const { itemId } = place.book
    actor.place = place
    if (actor.mode === 'hand' && itemId === this.heldId) return false
    if (wasHeld || actor.mode === 'hand') {
      actor.fly('drop')
      this.wake(actor)
      return false
    }
    if (actor.isAway) {
      actor.settle(this.floorOf(place))
      return false
    }
    if (actor.mode === 'flight') return !isSamePlace(old, place)
    if (old.row !== place.row || old.placed.board !== place.placed.board) return true
    // The book stays on its board. The board can be lower, because the shelf above has a new one.
    actor.x.aim(place.x)
    if (old.board !== place.board) {
      actor.shift.jump(actor.shift.value + (place.board - old.board) * this.row)
      actor.shift.aim(0)
    }
    if (!actor.x.isAtRest || !actor.shift.isAtRest) this.wake(actor)
    return false
  }

  private isVisible({ place }: Actor): boolean {
    const [first, last] = this.windows[place.area]
    return place.board >= first && place.board <= last
  }

  /** A part of the board is visible. The boards near the view aren't. */
  private isInView({ area, board }: Pick<Place, 'area' | 'board'>): boolean {
    const { top, bottom } = this.openings[area]
    const first = this.scrolls[area] / this.row
    return board > first - 0.99 && board < first + (top - bottom) / this.row - 0.01
  }

  private clampBoard({ area, board }: Place): number {
    const [first, last] = this.windows[area]
    return Math.max(first - 1, Math.min(last + 1, board))
  }

  /** The texture has space for the fullest part of the library, so a scroll never changes its size. */
  private prepareTexts(density: number) {
    let fullest = 0
    for (const area of AREAS) {
      const { top, bottom } = this.openings[area]
      const sums = this.boards[area].map((places) => places.reduce((sum, { book }) => sum + book.thicknessMm + 3, 0))
      const count = Math.round((top - bottom) / this.row) + 3
      let largest = 0
      for (let first = 0; first < Math.max(1, sums.length); first++) {
        largest = Math.max(largest, sums.slice(first, first + count).reduce((sum, each) => sum + each, 0))
      }
      fullest += largest
    }
    const isNew = this.atlas.prepare(density, this.row - tokens['size.plank'], fullest)
    const { book } = this.materials
    book.uAtlas.value = this.atlas.texture
    book.uAtlasTexel.value = [1 / this.atlas.size.width, 1 / this.atlas.size.height]
    if (isNew) this.isTextMissing = true
  }

  /** The next set of books gets its texts before it is visible. */
  private isTextMissing = true

  scroll(area: Area, position: number) {
    if (this.scrolls[area] === position) return
    this.scrolls[area] = position
    const [first, last] = this.windowOf(area)
    const window = this.windows[area]
    if (first !== window[0] || last !== window[1]) {
      this.windows[area] = [first, last]
      const wanted = this.placesNearView()
      for (const [itemId, actor] of this.actors) {
        if (wanted.delete(itemId) || this.isBusy(actor)) continue
        this.actors.delete(itemId)
        this.moving.delete(actor)
      }
      for (const [itemId, place] of wanted) this.actors.set(itemId, new Actor(place, this.floorOf(place)))
      this.mount()
    }
    for (const actor of this.actors.values()) {
      if (actor.place.area !== area || actor.mode !== 'shelf') continue
      actor.step(0, this.floorOf(actor.place))
      this.writeMatrices(actor)
    }
    this.uploadMatrices()
  }

  /** The visible boards, and one more at each end for a fast scroll. */
  private windowOf(area: Area): [number, number] {
    const { top, bottom } = this.openings[area]
    const first = Math.floor(this.scrolls[area] / this.row + 0.001) - 1
    return [Math.max(0, first), Math.ceil((this.scrolls[area] + top - bottom) / this.row - 0.001)]
  }

  private placesNearView(): Map<string, Place> {
    const near = new Map<string, Place>()
    for (const area of AREAS) {
      const [first, last] = this.windows[area]
      for (const places of this.boards[area].slice(first, last + 1)) for (const place of places) near.set(place.book.itemId, place)
    }
    return near
  }

  private isBusy(actor: Actor): boolean {
    return actor.mode !== 'shelf' || actor.isAway || actor.hasFocus
  }

  /** Fills the instances again with the books near the view. */
  private mount() {
    for (const part of this.parts) part.mesh.count = 0
    this.atlas.nextSet()
    this.covers.nextSet()
    for (const actor of this.actors.values()) {
      const cell = this.covers.request(actor.place.book)
      this.atlas.request(actor.place.book)
      // A book that comes into the view with a known cover has it at once.
      if (cell?.state === 'ready' && actor.cover.isAtRest) actor.cover.jump(1)
    }
    if (this.isTextMissing && this.actors.size > 0) {
      this.isTextMissing = false
      this.atlas.paint(ALL)
    }
    const color = new Color()
    for (const actor of this.actors.values()) {
      if (this.pages.mesh.count >= CAPACITY) break
      actor.isAway = actor.place.book.itemId === this.awayId
      actor.hasFocus = actor.place.book.itemId === this.focusedId
      this.addInstances(actor, color)
      this.writeMatrices(actor)
    }
    this.relax()
    for (const part of this.parts) part.uploadAll()
    if (this.moving.size > 0) this.motor.start(this.step)
    if (this.atlas.hasWork) this.motor.start(this.paint)
    this.onChange()
  }

  private addInstances(actor: Actor, color: Color) {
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

  private writeTraits(actor: Actor) {
    const { book, area } = actor.place
    // The furniture cuts only the books on its boards.
    const number = actor.mode === 'shelf' || (actor.mode === 'flight' && !actor.isLeaving && (actor.isCut || actor.pose.z < 20)) ? AREAS.indexOf(area) : FREE
    const variation = book.variation / 10_000
    this.cases[actor.binding].traits.setXYZW(actor.index, variation, wearOf(book), isGilded(book) ? 1 : 0, number + (actor.hasFocus ? FOCUS : 0))
    this.pages.traits.setW(actor.pageIndex, number)
    if (actor.ribbonIndex >= 0) this.ribbons.traits.setXYZW(actor.ribbonIndex, HEAD_STIFFNESS, actor.ribbon.value, -Math.sin(actor.pose.tip), number)
  }

  private writePictures(actor: Actor) {
    const { book } = actor.place
    const part = this.cases[actor.binding]
    const text = this.atlas.request(book)
    const [x, y, width, height] = text?.isPainted ? text.rect : [0, 0, 0, 0]
    part.rects.setXYZW(actor.index, x, y, width, height)
    const cover = this.covers.request(book)
    if (cover) part.covers.setXYZW(actor.index, ...cover.rect)
    part.shares.setX(actor.index, cover?.state === 'ready' ? actor.cover.value : 0)
  }

  /** Draws some of the missing texts in each frame. */
  private readonly paint = (): boolean => {
    if (this.atlas.paint()) {
      for (const actor of this.actors.values()) this.writePictures(actor)
      for (const part of Object.values(this.cases)) part.upload(part.rects, part.covers, part.shares)
    }
    return this.atlas.hasWork
  }

  private readonly paintCovers = (): boolean => {
    if (this.covers.paint()) {
      for (const actor of this.actors.values()) {
        if (actor.cover.target === 1 || this.covers.request(actor.place.book)?.state !== 'ready') continue
        actor.cover.aim(1)
        this.wake(actor)
      }
    }
    return this.covers.hasWork
  }

  repaint() {
    this.atlas.repaint()
    this.motor.start(this.paint)
  }

  /** The height of the board under a book. */
  floorOf({ area, board }: Pick<Place, 'area' | 'board'>): number {
    return this.openings[area].top - (board + 1) * this.row + tokens['size.plank'] + this.scrolls[area]
  }

  private writeMatrices(actor: Actor) {
    const { place, binding, pose } = actor
    const { book } = place
    const size = actor.isAway ? 0 : 1
    writePose(this.cases[binding].mesh.instanceMatrix.array, actor.index, pose, size, 0, 0, 0)
    writePose(this.pages.mesh.instanceMatrix.array, actor.pageIndex, pose, size, BOARD_MM[binding], OVERHANG_MM[binding], -CURVE[binding] * book.thicknessMm - 1)
    if (actor.ribbonIndex >= 0) {
      writePose(this.ribbons.mesh.instanceMatrix.array, actor.ribbonIndex, pose, size, ribbonPlace(book), book.heightMm, 0)
    }
  }

  private uploadMatrices() {
    for (const part of this.parts) part.upload(part.mesh.instanceMatrix)
    this.onChange()
  }

  private readonly step = (seconds: number): boolean => {
    let isGone = false
    for (const actor of this.moving) {
      const state = actor.step(seconds, this.floorOf(actor.place))
      const { itemId } = actor.place.book
      if (state === 'gone') {
        this.actors.delete(itemId)
        this.moving.delete(actor)
        isGone = true
        continue
      }
      if (state === 'rest') this.moving.delete(actor)
      if (state === 'landed') {
        if (!actor.isSilent) {
          playSound('thud', { weight: actor.weight })
          this.pushNeighbors(actor)
          this.onLanded(itemId)
        }
        actor.isSilent = false
      }
      if (state !== 'moving' && !this.isVisible(actor) && !this.isBusy(actor)) {
        this.actors.delete(itemId)
        this.moving.delete(actor)
        isGone = true
        continue
      }
      this.writeMatrices(actor)
      this.writeTraits(actor)
      this.cases[actor.binding].shares.setX(actor.index, actor.cover.value)
    }
    if (isGone) this.mount()
    for (const part of this.parts) part.upload(part.traits, part.shares)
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
    const before = this.hoveredId
    this.hoveredId = itemId
    for (const id of [before, itemId]) if (id !== null) this.tipOut(id)
  }

  /** The book with the focus of the keyboard has a line of light and is a little out of its row. */
  focus(itemId: string | null) {
    if (this.focusedId === itemId) return
    const before = this.focusedId
    this.focusedId = itemId
    for (const id of [before, itemId]) {
      const actor = id === null ? undefined : this.actors.get(id)
      if (!actor) continue
      actor.hasFocus = id === itemId
      this.tipOut(actor.place.book.itemId)
    }
  }

  get focused(): string | null {
    return this.focusedId
  }

  private tipOut(itemId: string) {
    const actor = this.actors.get(itemId)
    if (!actor) return
    const isOut = itemId === this.hoveredId || itemId === this.focusedId
    const { book } = actor.place
    const space = this.row - tokens['size.plank'] - book.heightMm - 2
    const most = Math.max(0.02, Math.atan2(space, Math.min(book.widthMm, tokens['size.board-depth'])))
    actor.tip.aim(isOut ? Math.min(tokens['motion.tip'] * RADIANS, most) : 0)
    actor.pull.aim(actor.rest + (isOut ? 9 : 0))
    this.wake(actor)
  }

  private lift(itemId: string) {
    const actor = this.actors.get(itemId)
    if (!actor) return
    actor.take(tokens['motion.lift'])
    playSound('lift', { weight: actor.weight })
    this.wake(actor)
  }

  /** Moves the book in the hand to a point: the left end of its foot. */
  carry(x: number, y: number) {
    const actor = this.heldId === null ? undefined : this.actors.get(this.heldId)
    if (actor?.mode !== 'hand') return
    actor.carryTo(x, y)
    this.wake(actor)
  }

  /** The cart pushes a book back that it doesn't take. */
  refuse() {
    const actor = this.heldId === null ? undefined : this.actors.get(this.heldId)
    if (actor?.mode !== 'hand') return
    actor.handLean.push(tokens['motion.shake-angle'] * RADIANS * 34)
    actor.handX.push(-700)
    this.wake(actor)
  }

  /** The reader has the book, so its place is empty. */
  setAway(itemId: string | null) {
    const before = this.awayId === null ? undefined : this.actors.get(this.awayId)
    this.awayId = itemId
    if (before) {
      before.isAway = false
      before.settle(this.floorOf(before.place))
      this.wake(before)
    }
    const actor = itemId === null ? undefined : this.actors.get(itemId)
    if (actor) {
      actor.isAway = true
      this.wake(actor)
    }
    if (itemId === null) this.setOpenness(0)
  }

  /**
   * The pulled book is out of its gap from 0 to 1. The neighbors follow it in each frame: they lean into the free
   * space, and before the book comes back, they stand up and give way.
   */
  setOpenness(openness: number) {
    if (this.openness === openness) return
    this.openness = openness
    this.relax()
  }

  private neighbor(actor: Actor, step: number): Actor | undefined {
    const { area, board, book } = actor.place
    const places = this.boards[area][board] ?? []
    const other = places[places.findIndex((each) => each.book.itemId === book.itemId) + step]
    return other && this.actors.get(other.book.itemId)
  }

  private readonly targets = new Map<Actor, number>()

  private relax() {
    const { targets } = this
    targets.clear()
    const away = this.awayId === null ? undefined : this.actors.get(this.awayId)
    if (away && this.openness > 0) {
      const into = smooth(0.3, 0.85, this.openness)
      // The hinges of the book push the neighbors apart while it is in the gap.
      const apart = smooth(0.02, 0.16, this.openness) * (1 - smooth(0.2, 0.42, this.openness))
      for (const [step, share, room] of [[1, 1, 0.7], [-1, 0.4, 0.3]] as const) {
        const other = this.neighbor(away, step)
        if (!other || other.mode !== 'shelf' || other.place.placed.leanDegrees > 0) continue
        const widest = Math.asin(Math.min(1, away.place.book.thicknessMm / other.place.book.heightMm))
        const most = Math.min(tokens['motion.relax'] * RADIANS * share, widest * room)
        targets.set(other, step * (most * into - tokens['motion.push'] * RADIANS * 0.8 * apart))
      }
      for (const step of [2, -2]) {
        const other = this.neighbor(away, step)
        if (other?.mode === 'shelf' && other.place.placed.leanDegrees === 0) {
          targets.set(other, Math.sign(step) * -tokens['motion.push'] * RADIANS * 0.35 * apart)
        }
      }
    }
    for (const actor of this.actors.values()) {
      const target = actor.place.placed.leanDegrees * RADIANS + (targets.get(actor) ?? 0)
      if (actor.lean.target === target) continue
      actor.lean.aim(target)
      this.wake(actor)
    }
  }

  /** A heavy book that comes to its board pushes its neighbors more. */
  private pushNeighbors(landed: Actor) {
    const strength = tokens['motion.push'] * RADIANS * (0.5 + 1.4 * landed.weight) * PUSH_SPEED
    for (const step of [-3, -2, -1, 1, 2, 3]) {
      const other = this.neighbor(landed, step)
      if (other?.mode !== 'shelf') continue
      other.lean.push((-Math.sign(step) * strength) / Math.abs(step))
      this.wake(other)
    }
  }

  /** Where the book is on its board, for the start and the end of a pull-out. */
  poseOf(itemId: string): Pose | null {
    const place = this.places.get(itemId)
    if (!place) return null
    const actor = this.actors.get(itemId)
    if (actor?.mode === 'shelf') return actor.pose
    return { ...new Actor(place, this.floorOf(place)).pose }
  }

  bookOf(itemId: string): BookView | undefined {
    return this.places.get(itemId)?.book
  }

  placeOf(itemId: string): Place | undefined {
    return this.places.get(itemId)
  }

  /** The nearest book on a board that a ray hits. */
  pick(ray: Ray): Place | null {
    let nearest = Infinity
    let found: Place | null = null
    for (const actor of this.actors.values()) {
      if (actor.isAway || actor.mode !== 'shelf') continue
      const { place, binding } = actor
      const distance = hit(this.cases[binding].mesh.instanceMatrix.array, actor.index * 16, ray, place.book)
      if (distance >= nearest) continue
      const y = ray.origin.y + ray.direction.y * distance
      const { top, bottom } = this.openings[place.area]
      if (y < bottom || y > top) continue
      nearest = distance
      found = place
    }
    return found
  }

  /** The books near the view, for the tests. */
  get visible(): { place: Place; pose: Pose; mode: Actor['mode']; isLoose: boolean; hasCover: boolean; hasText: boolean; hasRibbon: boolean; isAway: boolean; isOut: boolean }[] {
    return [...this.actors.values()].map((actor) => ({
      place: actor.place,
      pose: actor.pose,
      mode: actor.mode,
      isAway: actor.isAway,
      isLoose: actor.mode === 'flight' && !actor.isCut && !this.isInView(actor.place),
      isOut: actor.place.book.itemId === this.hoveredId || actor.hasFocus,
      hasRibbon: actor.ribbonIndex >= 0,
      hasCover: this.covers.request(actor.place.book)?.state === 'ready',
      hasText: this.atlas.request(actor.place.book)?.isPainted === true,
    }))
  }

  dispose() {
    for (const motion of [this.step, this.paint, this.paintCovers]) this.motor.stop(motion)
    for (const part of this.parts) {
      part.mesh.geometry.dispose()
      part.mesh.dispose()
    }
  }
}

function isSamePlace(first: Place, second: Place): boolean {
  return first.row === second.row && first.board === second.board && Math.abs(first.x - second.x) < 0.5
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
