import type { BookView } from 'art-library-client'
import type { Group, Ray } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { Materials } from '../materials/materials.ts'
import type { Motor } from '../springs.ts'
import { Actor, type Area, type DrawerSpace, type Place } from './Actor.ts'
import { BookInstances } from './BookInstances.ts'
import { Boards, isSamePlace, type Opening } from './Boards.ts'
import type { CoverShelf } from './CoverShelf.ts'
import { leansBeside, pushNeighbors, type NeighborOf } from './neighbors.ts'
import type { Pose } from './pose.ts'
import type { SpineAtlas } from './SpineAtlas.ts'

const ANOTHER_BAY_MM = 300

/** The books of the library on their boards. */
export interface Arrangement {
  boards: Record<Area, Place[][]>
  openings: Record<Area, Opening>
  /** The book in the hand of the user. */
  heldId: string | null
  /** The shelf that the duster sorted, when this change is a tidy-up. */
  tidyRow: string | null
  /** The shelves have another order, or one of them is gone. */
  hasOtherShelves: boolean
}

const RADIANS = Math.PI / 180
/** More books than this start at the same moment. */
const MAX_STAGGERED = 24
/** The books of the first load come from this distance. */
const ARRIVAL_MM = 190
/** More than the width of the room. */
const FAR_MM = 10_000
/** With many new books, only one of them in this time makes a sound. */
const THUD_MS = 320

/**
 * All books of the room and their motions. Only the books near the view have an actor. The books move without React. A
 * book that changes its place goes there, and a scroll or a new size of the window moves no book.
 *
 * `Boards` knows the places, `Actor` moves one book, and `BookInstances` draws them.
 */
export class BookField {
  readonly group: Group
  private readonly motor: Motor
  private readonly atlas: SpineAtlas
  private readonly covers: CoverShelf
  private readonly materials: Materials
  private readonly boards: Boards
  private readonly instances: BookInstances
  private readonly row: number
  /** Called when a book moved, because its shadow moved too. */
  onChange: () => void = () => undefined
  /** Called when a book from the hand is on its board. */
  onLanded: (itemId: string) => void = () => undefined

  private readonly actors = new Map<string, Actor>()
  private readonly moving = new Set<Actor>()
  private hasBooks = false
  /** The first texts are there before their books are visible. */
  private isTextMissing = true
  private hoveredId: string | null = null
  private focusedId: string | null = null
  private heldId: string | null = null
  private awayId: string | null = null
  private giving: { place: Place; pose: Pose } | null = null
  /** The open drawer that the next new books come from. */
  private source: { drawer: DrawerSpace; isMany: boolean } | null = null
  /** The book that goes back into its drawer with the next change of the library. */
  private returning: { itemId: string; drawer: DrawerSpace } | null = null
  /** When the next new book can start. */
  private nextStart = 0
  private lastThud = 0
  private hadBooksInDrawer = false
  /**
   * A new book came out of the drawer. Returns `true` when the shelves show its place at the end of their travel, so the
   * book goes there in front of the reader.
   */
  onEmerge: (place: Place, isMany: boolean) => boolean = () => true
  /** The last book left the drawer, or it is in it. */
  onDrawerFree: () => void = () => undefined
  /** A book landed in the crate. */
  onGiven: (weight: number) => void = () => undefined
  /** How far the pulled book is out of its gap, from 0 to 1. */
  private openness = 0

  /** @param row the height of a board with its books */
  constructor(materials: Materials, atlas: SpineAtlas, covers: CoverShelf, motor: Motor, row: number) {
    this.materials = materials
    this.atlas = atlas
    this.covers = covers
    this.motor = motor
    this.row = row
    this.boards = new Boards(row)
    this.instances = new BookInstances(materials, atlas, covers)
    this.group = this.instances.group
    materials.covers.value = covers.texture
    materials.book.uSpace.value = row - tokens['size.plank']
    covers.onReady = () => {
      this.motor.start(this.paintCovers, true)
    }
  }

  /** Puts the books on the boards. A book with a new place goes there from its old one. */
  arrange({ boards, openings, heldId, tidyRow, hasOtherShelves }: Arrangement, density: number) {
    const isFirst = !this.hasBooks
    const before = this.boards.set(boards, openings)
    this.hasBooks ||= this.boards.size > 0
    const held = this.heldId
    this.heldId = heldId
    this.prepareTexts(density)
    this.requestTexts()
    this.materials.book.uClip.value = [openings.bookcase.bottom, openings.bookcase.top, openings.cart.bottom, openings.cart.top]

    if (this.source && !isFirst) this.takeOut(this.source, before)
    const wanted = this.boards.nearView()
    const moved: Actor[] = []
    const first: Actor[] = []
    for (const actor of this.actors.values()) {
      const { itemId } = actor.place.book
      const place = this.boards.of(itemId)
      wanted.delete(itemId)
      if (!place) {
        if (itemId === heldId || actor.isGiven) continue
        if (itemId === this.giving?.place.book.itemId) {
          actor.give(this.giving.pose)
          this.giving = null
          this.wake(actor)
          continue
        }
        if (itemId === this.returning?.itemId) {
          actor.store(this.returning.drawer)
          this.materials.book.uDrawer.value = this.returning.drawer.bottom
          this.returning = null
          this.hadBooksInDrawer = true
          this.wake(actor)
          continue
        }
        if (this.boards.isNearView(actor.place) && !isFirst) {
          actor.fly('leave')
          actor.isCut = !this.boards.isInView(actor.place)
          this.wake(actor)
        } else this.remove(actor)
        continue
      }
      if (this.follow(actor, place, itemId === held, hasOtherShelves)) moved.push(actor)
    }
    for (const [itemId, place] of wanted) {
      const old = before.get(itemId)
      const actor = this.add(place)
      if (isFirst) {
        // The books on a hidden board are there already. They would slide in front of the furniture.
        if (this.boards.isInView(place)) first.push(actor)
        continue
      }
      if (old && isSamePlace(old, place)) continue
      if (old) {
        // The book comes from a board that isn't near the view, so it starts at the edge.
        actor.pose.x = old.x
        actor.pose.y = this.boards.floorOf({ ...old, board: this.boards.clamp(old) })
        moved.push(actor)
      } else {
        actor.pose.z += 220
        actor.pose.y += 40
        actor.fly('arrive')
        actor.isCut = !this.boards.isInView(place)
        this.wake(actor)
      }
    }
    moved.forEach((actor, order) => {
      const old = before.get(actor.place.book.itemId)
      const isTidy = tidyRow !== null && actor.place.row === tidyRow
      actor.fly('move', isTidy ? (Math.min(order, MAX_STAGGERED) * tokens['motion.stagger']) / 1000 : 0, order)
      actor.isCut = !this.boards.isInView(actor.place) || (!!old && !this.boards.isInView(old))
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

  /**
   * The next new books come out of this drawer, or `null` when none come.
   *
   * @param isMany the books come one after the other, and they are quiet
   */
  expect(drawer: DrawerSpace | null, isMany = false) {
    this.source = drawer && { drawer, isMany }
  }

  /** The next change of the library takes this book away, and it goes into the drawer. */
  sendBack(itemId: string, drawer: DrawerSpace): boolean {
    if (!this.actors.has(itemId)) return false
    this.returning = { itemId, drawer }
    return true
  }

  /** A book is in the drawer or on its way out. */
  get hasBooksInDrawer(): boolean {
    for (const actor of this.moving) if (actor.isInDrawer) return true
    return false
  }

  private takeOut({ drawer, isMany }: { drawer: DrawerSpace; isMany: boolean }, before: ReadonlyMap<string, Place>) {
    const now = performance.now()
    for (const place of this.boards.all) {
      const { itemId } = place.book
      if (before.has(itemId) || this.actors.has(itemId)) continue
      if (!isMany) this.source = null
      if (!this.onEmerge(place, isMany)) continue
      const actor = this.add(place)
      const start = Math.max(now, this.nextStart)
      this.nextStart = start + tokens['motion.emerge-pause']
      actor.emerge(drawer, (start - now) / 1000)
      actor.isSilent = isMany
      this.materials.book.uDrawer.value = drawer.bottom
      this.hadBooksInDrawer = true
      this.wake(actor)
    }
  }

  /** Gives a book its new place. Returns `true` when the book must leave its board for it. */
  private follow(actor: Actor, place: Place, wasHeld: boolean, hasOtherShelves: boolean): boolean {
    const old = actor.place
    const { itemId } = place.book
    actor.place = place
    if (actor.mode === 'hand' && itemId === this.heldId) return false
    // A book from the crate or from the drawer goes back like one from the hand.
    if (wasHeld || actor.mode === 'hand' || actor.isGiven || actor.isStored) {
      actor.fly('drop')
      this.wake(actor)
      return false
    }
    if (actor.isAway) {
      actor.settle(this.floorOf(place))
      return false
    }
    if (actor.isEmerging) return false
    if (actor.mode === 'flight') return !isSamePlace(old, place)
    if (old.row !== place.row || old.placed.board !== place.placed.board) return true
    // The whole shelf has another place. Its books pass in front of the other ones.
    if (hasOtherShelves && (old.board !== place.board || Math.abs(old.x - place.x) > ANOTHER_BAY_MM)) return true
    // The book stays on its board. The board can be lower, because the shelf above has a new one.
    actor.x.aim(place.x)
    if (old.board !== place.board) {
      actor.shift.jump(actor.shift.value + (place.board - old.board) * this.row)
      actor.shift.aim(0)
    }
    if (!actor.x.isAtRest || !actor.shift.isAtRest) this.wake(actor)
    return false
  }

  private add(place: Place): Actor {
    const actor = new Actor(place, this.floorOf(place))
    this.actors.set(place.book.itemId, actor)
    return actor
  }

  /** The only way out of the collections. An actor that stays in one of them writes over another book. */
  private remove(actor: Actor) {
    this.actors.delete(actor.place.book.itemId)
    this.moving.delete(actor)
  }

  /** The texture has space for the fullest part of the library, so a scroll never changes its size. */
  private prepareTexts(density: number) {
    const isNew = this.atlas.prepare(density, this.row - tokens['size.plank'], this.boards.fullest)
    const { book } = this.materials
    book.uAtlas.value = this.atlas.texture
    book.uAtlasTexel.value = [1 / this.atlas.size.width, 1 / this.atlas.size.height]
    if (isNew) this.isTextMissing = true
  }

  /** @param stop the first board at the end of the travel, or `null` while it isn't known */
  scroll(area: Area, position: number, stop: number | null) {
    const { hasMoved, hasNewRange, hasNewStop } = this.boards.scroll(area, position, stop)
    if (hasNewStop && stop !== null) this.requestTexts()
    if (!hasMoved) return
    if (hasNewRange) {
      const wanted = this.boards.nearView()
      for (const [itemId, actor] of this.actors) if (!wanted.delete(itemId) && !this.isBusy(actor)) this.remove(actor)
      for (const place of wanted.values()) this.add(place)
      this.mount()
    }
    for (const actor of this.actors.values()) {
      if (actor.place.area !== area || actor.mode !== 'shelf') continue
      actor.step(0, this.floorOf(actor.place))
      this.instances.writeMatrices(actor)
    }
    this.uploadMatrices()
  }

  private isBusy(actor: Actor): boolean {
    return actor.mode !== 'shelf' || actor.isAway || actor.hasFocus
  }

  /** Fills the instances again with the books near the view. */
  private mount() {
    this.covers.nextSet()
    for (const actor of this.actors.values()) {
      const { book } = actor.place
      const cover = this.covers.request(book)
      // A book that comes into the view with a known cover or text has it at once.
      if (cover?.state === 'ready' && actor.cover.isAtRest) actor.cover.jump(1)
      if (actor.text.isAtRest) actor.text.jump(this.atlas.find(book)?.isPainted ? 1 : 0)
      actor.isAway = book.itemId === this.awayId
      actor.hasFocus = book.itemId === this.focusedId
    }
    this.instances.fill(this.actors.values())
    this.relax()
    if (this.moving.size > 0) this.motor.start(this.step)
    this.onChange()
  }

  /** Only the books at the end of the travel get new texts. The other ones pass too fast to read. */
  private requestTexts() {
    const { visible, hidden } = this.boards.nearStop()
    if (visible.length + hidden.length === 0) return
    this.atlas.request(visible, hidden)
    if (this.isTextMissing) {
      this.isTextMissing = false
      this.atlas.paint(true)
    }
    if (this.atlas.hasWork) this.motor.start(this.paint)
    this.showTexts()
  }

  /** Draws some of the missing texts in each frame. */
  private readonly paint = (): boolean => {
    if (this.atlas.paint()) this.showTexts()
    return this.atlas.hasWork
  }

  private showTexts() {
    for (const actor of this.actors.values()) {
      const target = this.atlas.find(actor.place.book)?.isPainted ? 1 : 0
      if (actor.text.target !== target) {
        if (target === 1 && this.boards.isInView(actor.place)) {
          actor.text.aim(1)
          this.wake(actor)
        } else actor.text.jump(target)
      }
      this.instances.writePictures(actor)
    }
    this.instances.uploadPictures()
  }

  private readonly paintCovers = (): boolean => {
    if (this.covers.paint()) {
      for (const actor of this.actors.values()) {
        if (actor.cover.target === 1 || !this.covers.isReady(actor.place.book)) continue
        actor.cover.aim(1)
        this.wake(actor)
      }
    }
    return this.covers.hasWork
  }

  /** The fonts changed. */
  repaint() {
    this.atlas.repaint()
    this.motor.start(this.paint)
  }

  floorOf(place: Pick<Place, 'area' | 'board'>): number {
    return this.boards.floorOf(place)
  }

  private uploadMatrices() {
    this.instances.uploadMatrices()
    this.onChange()
  }

  private readonly step = (seconds: number): boolean => {
    let isGone = false
    for (const actor of this.moving) {
      const state = actor.step(seconds, this.floorOf(actor.place))
      if (state === 'rest') this.moving.delete(actor)
      if (state === 'landed') this.land(actor)
      if (state === 'given') this.onGiven(actor.weight)
      const isHidden = state !== 'moving' && !this.boards.isNearView(actor.place) && !this.isBusy(actor)
      if (state === 'gone' || isHidden) {
        this.remove(actor)
        isGone = true
        continue
      }
      this.instances.writeMatrices(actor)
      this.instances.writeTraits(actor)
      this.instances.writeShares(actor)
    }
    if (isGone) this.mount()
    const { hasBooksInDrawer } = this
    if (this.hadBooksInDrawer && !hasBooksInDrawer) this.onDrawerFree()
    this.hadBooksInDrawer = hasBooksInDrawer
    this.instances.uploadTraits()
    this.uploadMatrices()
    return this.moving.size > 0
  }

  /**
   * The next change of the library takes this book away, and it goes into the crate.
   *
   * @param pose its place in the crate
   */
  give(place: Place, pose: Pose) {
    this.sinkGiven()
    this.giving = { place, pose }
  }

  /** The book in the crate, while the user can take it back. An older one can still sink. */
  get given(): BookView | null {
    return this.giving?.place.book ?? [...this.actors.values()].find((actor) => actor.isGiven && !actor.isSinking)?.place.book ?? null
  }

  /** The graphics card started again, and the book in the crate wasn't in its place in the library. */
  standInCrate(place: Place, pose: Pose) {
    const actor = this.add(place)
    actor.stand(pose)
    this.atlas.request([place.book], [])
    this.motor.start(this.paint)
    this.mount()
    this.wake(actor)
  }

  /** The user can't take the book back anymore. */
  sinkGiven() {
    for (const actor of this.actors.values()) {
      if (!actor.isGiven || actor.isSinking) continue
      actor.sink()
      this.wake(actor)
    }
  }

  private land(actor: Actor) {
    if (this.awayId === null) actor.lean.aim(this.leanOf(actor))
    if (!actor.isSilent) {
      playSound('thud', { weight: actor.weight })
      for (const other of pushNeighbors(actor, this.neighborOf)) this.wake(other)
      this.onLanded(actor.place.book.itemId)
    }
    // A long list of new books is a quiet row of thuds.
    else if (actor.hasEmerged && performance.now() - this.lastThud > THUD_MS) {
      this.lastThud = performance.now()
      playSound('thud', { weight: actor.weight * 0.5 })
    }
    actor.isSilent = false
    actor.hasEmerged = false
  }

  private wake(actor: Actor) {
    this.moving.add(actor)
    this.motor.start(this.step, actor.isMotionSmall)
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

  get hovered(): string | null {
    return this.hoveredId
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
    if (this.awayId === null) actor.lean.aim(this.leanOf(actor))
    this.wake(actor)
  }

  /**
   * The angle of a book beside its neighbors. The back of a tipped book is higher than the book itself. So a leaning one
   * stands up a little, and its top still touches the book beside it and doesn't go into it.
   */
  private leanOf(actor: Actor): number {
    const lean = actor.place.placed.leanDegrees * RADIANS
    const tip = actor.tip.target
    const { heightMm, widthMm, thicknessMm } = actor.place.book
    // The next book of the board can also be in the other half of the bookcase.
    const next = this.neighborOf(actor, 1)
    const isBeside = next !== undefined && next.place.x - actor.place.x < thicknessMm * 2
    if (lean <= 0 || tip === 0 || isBeside) return lean
    return Math.asin((Math.sin(lean) * heightMm) / (heightMm * Math.cos(tip) + widthMm * Math.sin(tip)))
  }

  private lift(itemId: string) {
    const actor = this.actors.get(itemId)
    if (!actor) return
    actor.take(tokens['motion.lift'])
    playSound('lift', { weight: actor.weight })
    this.wake(actor)
  }

  private get held(): Actor | null {
    const actor = this.heldId === null ? undefined : this.actors.get(this.heldId)
    return actor?.mode === 'hand' ? actor : null
  }

  /** Moves the book in the hand to a point: the left end of its foot. */
  carry(x: number, y: number) {
    const { held } = this
    if (!held) return
    held.carryTo(x, y)
    this.wake(held)
  }

  /** The cart pushes a book back that it doesn't take. */
  refuse() {
    const { held } = this
    if (!held) return
    held.handLean.push(tokens['motion.shake-angle'] * RADIANS * 34)
    held.handX.push(-700)
    this.wake(held)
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

  /** The pulled book is out of its gap from 0 to 1. The neighbors follow it in each frame. */
  setOpenness(openness: number) {
    if (this.openness === openness) return
    this.openness = openness
    this.relax()
  }

  private readonly neighborOf: NeighborOf = (actor, step) => {
    const place = this.boards.neighborOf(actor.place, step)
    return place && this.actors.get(place.book.itemId)
  }

  private relax() {
    const away = this.awayId === null ? undefined : this.actors.get(this.awayId)
    const leans = away && leansBeside(away, this.openness, this.neighborOf)
    for (const actor of this.actors.values()) {
      const target = this.leanOf(actor) + (leans?.get(actor) ?? 0)
      if (actor.lean.target === target) continue
      actor.lean.aim(target)
      this.wake(actor)
    }
  }

  /** Where the book is on its board, for the start and the end of a pull-out. */
  poseOf(itemId: string): Pose | null {
    const place = this.boards.of(itemId)
    if (!place) return null
    const actor = this.actors.get(itemId)
    if (actor?.mode === 'shelf') return actor.pose
    return { ...new Actor(place, this.floorOf(place)).pose }
  }

  bookOf(itemId: string): BookView | undefined {
    return this.lastPlaceOf(itemId)?.book
  }

  /** A book in the hand that isn't over a board has no place in the library, but it had one before. */
  lastPlaceOf(itemId: string): Place | undefined {
    return this.placeOf(itemId) ?? this.actors.get(itemId)?.place
  }

  get places(): Place[] {
    return this.boards.all
  }

  placeOf(itemId: string): Place | undefined {
    return this.boards.of(itemId)
  }

  /** The book nearest to a place on some boards. The wanted board comes first. */
  nearestOn(area: Area, first: number, last: number, board: number, x: number): string | null {
    let nearest = Infinity
    let found: string | null = null
    for (const place of this.boards.on(area, first, last)) {
      const distance = Math.abs(place.x - x) + Math.abs(place.board - board) * FAR_MM
      if (distance >= nearest) continue
      nearest = distance
      found = place.book.itemId
    }
    return found
  }

  /** The nearest book on a board that a ray hits. */
  pick(ray: Ray): Place | null {
    let nearest = Infinity
    let found: Place | null = null
    for (const actor of this.actors.values()) {
      if (actor.isAway || actor.mode !== 'shelf') continue
      const distance = this.instances.distanceTo(actor, ray)
      if (distance >= nearest) continue
      const y = ray.origin.y + ray.direction.y * distance
      const { top, bottom } = this.boards.openings[actor.place.area]
      if (y < bottom || y > top) continue
      nearest = distance
      found = actor.place
    }
    return found
  }

  /** The books near the view, for the tests. */
  get visible() {
    return [...this.actors.values()].map((actor) => ({
      place: actor.place,
      pose: actor.pose,
      mode: actor.mode,
      isAway: actor.isAway,
      isOut: actor.place.book.itemId === this.hoveredId || actor.hasFocus,
      hasRibbon: actor.ribbonIndex >= 0,
      hasCover: this.covers.isReady(actor.place.book),
      hasText: this.atlas.find(actor.place.book)?.isPainted === true,
      ...this.instances.drawnOf(actor),
    }))
  }

  /** Draws some books or not, for the tests. */
  hide(itemIds: readonly string[], isHidden: boolean) {
    this.instances.hide(itemIds.flatMap((itemId) => this.actors.get(itemId) ?? []), isHidden)
  }

  dispose() {
    for (const motion of [this.step, this.paint, this.paintCovers]) this.motor.stop(motion)
    this.instances.dispose()
  }
}
