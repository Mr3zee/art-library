import type { BookView } from 'art-library-client'
import { Matrix4, Vector3, type Group, type Ray } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { Materials } from '../materials/materials.ts'
import type { Motor } from '../springs.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { Actor, Load, type Area, type DrawerSpace, type Place } from './Actor.ts'
import { BookInstances } from './BookInstances.ts'
import { Boards, isSamePlace, type Opening } from './Boards.ts'
import type { CoverShelf } from './CoverShelf.ts'
import { leansBeside, pushNeighbors, type NeighborOf } from './neighbors.ts'
import type { Pose } from './pose.ts'
import { inLoads, isStacked } from './loads.ts'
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
/** A new book waits this long for the picture of its cover, so it doesn't change on its way. */
const PICTURE_MS = 1200
/** The place of a new book is so near to its drawer that the next book must wait until this one is in its row. */
const NEAR_MM = 260

/** A new book in the drawer. */
interface NewBook {
  place: Place
  drawer: DrawerSpace
  isMany: boolean
  since: number
}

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
  /** The drawer that the books of a list come from. */
  private listDrawer: DrawerSpace | null = null
  /** The single new book that comes with a later change of the library. */
  private expected: { book: BookView; drawer: DrawerSpace } | null = null
  /** The index card of a new book is still on its way into the drawer. */
  private isBlocked = false
  /** The new books that are still in the drawer, by their IDs. */
  private readonly queue = new Map<string, NewBook>()
  /** The books of the list that left the drawer. */
  private leftDrawer = 0
  /** The time of the flights in seconds. It is slower than the real time after a slow frame, so two stacks keep their distance. */
  private clock = 0
  /** The books that go back into their drawer with the next change of the library. */
  private returning: { itemIds: ReadonlySet<string>; drawer: DrawerSpace } | null = null
  /** When the next new books can start. */
  private nextStart = 0
  /** Books are on their way out of their rows, and the other books stay where they are until then. */
  private isHolding = false
  private lastThud = 0
  private hadBooksInDrawer = false
  /**
   * A new book came out of the drawer. Returns `true` when the shelves show its place at the end of their travel, so the
   * book goes there in front of the reader.
   */
  onEmerge: (place: Place, isMany: boolean) => boolean = () => true
  /** The last book left the drawer, or it is in it. */
  onDrawerFree: () => void = () => undefined
  /** The books that go back into the drawer are out of their rows. */
  onOut: () => void = () => undefined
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

    for (const [itemId, book] of this.queue) {
      const place = this.boards.of(itemId)
      if (place) book.place = place
      else this.queue.delete(itemId)
    }
    if (!isFirst) this.takeOut(before)
    const wanted = this.wanted
    const stored = this.returning ? [...this.actors.values()].filter((actor) => this.returning?.itemIds.has(actor.place.book.itemId) && !this.boards.of(actor.place.book.itemId)) : []
    if (stored.length > 0) this.isHolding = true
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
        // The library can change again while a book is on its way back into the drawer.
        if (stored.includes(actor) || actor.isStored) continue
        if (this.boards.isNearView(actor.place) && !isFirst) {
          actor.fly('leave')
          actor.isCut = !this.boards.isInView(actor.place)
          this.wake(actor)
        } else this.remove(actor)
        continue
      }
      if (this.follow(actor, place, itemId === held, hasOtherShelves)) moved.push(actor)
    }
    if (this.returning && stored.length > 0) this.takeIn(stored, this.returning.drawer)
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

  /** The new books come out of this drawer, or `null` when none come. After the first ones, they come in stacks. */
  expectList(drawer: DrawerSpace | null) {
    this.listDrawer = drawer
    if (drawer) this.leftDrawer = 0
  }

  expectBook(expected: { book: BookView; drawer: DrawerSpace } | null) {
    this.expected = expected
  }

  /** While something else moves in the drawer, the new book waits. */
  block(isBlocked: boolean) {
    this.isBlocked = isBlocked
  }

  /** The next change of the library takes these books away, and the ones near the view go into the drawer. */
  sendBack(itemIds: readonly string[], drawer: DrawerSpace): boolean {
    if (!itemIds.some((itemId) => this.actors.has(itemId))) return false
    this.returning = { itemIds: new Set(itemIds), drawer }
    return true
  }

  /** The corners of each book on its way between a drawer and a board. */
  get carried(): Vector3[][] {
    return [...this.moving].filter((actor) => actor.isCarried).map((actor) => {
      const { matrix, size: [thickness, height, width] } = this.instances.drawnOf(actor)
      const transform = new Matrix4().fromArray(matrix)
      return [0, thickness].flatMap((x) => [0, height].flatMap((y) => [-width, 0].map((z) => new Vector3(x, y, z).applyMatrix4(transform))))
    })
  }

  /** A book is in the drawer, or on its way out or in. */
  get hasBooksInDrawer(): boolean {
    if (this.queue.size > 0) return true
    for (const actor of this.moving) if (actor.needsDrawer) return true
    return false
  }

  /** The books near the view that aren't in the drawer. */
  private get wanted(): Map<string, Place> {
    const wanted = this.boards.nearView()
    for (const itemId of this.queue.keys()) wanted.delete(itemId)
    return wanted
  }

  private takeOut(before: ReadonlyMap<string, Place>) {
    const { expected, listDrawer } = this
    if (!expected && !listDrawer) return
    for (const place of this.boards.all) {
      const { itemId } = place.book
      if (before.has(itemId) || this.actors.has(itemId) || this.queue.has(itemId)) continue
      // The book in the drawer has no ID of an item yet, but each edition has its own look.
      const isSingle = expected?.book.title === place.book.title && expected.book.variation === place.book.variation
      const drawer = isSingle ? expected.drawer : listDrawer
      if (!drawer) continue
      if (isSingle) this.expected = null
      this.queue.set(itemId, { place, drawer, isMany: !isSingle, since: performance.now() })
      this.materials.book.uDrawer.value = drawer.bottom
      this.covers.request(place.book)
    }
    if (this.queue.size === 0) return
    this.hadBooksInDrawer = true
    this.motor.start(this.step)
  }

  /** The next books leave the drawer when the way is free: the first ones of a list alone, and then small stacks. */
  private readonly release = (seconds: number) => {
    const now = performance.now()
    let hasChanged = false
    while (this.queue.size > 0 && (this.clock >= this.nextStart || prefersReducedMotion())) {
      // A single book doesn't wait for the rest of a list.
      const waiting = [...this.queue.values()].sort((a, b) => Number(a.isMany) - Number(b.isMany))
      const [first] = waiting
      if (!first || (this.isBlocked && !first.isMany)) break
      const count = isStacked(this.leftDrawer) && first.isMany ? (inLoads(waiting.map(({ place }) => place), 1)[0]?.length ?? 1) : 1
      const next = waiting.slice(0, count)
      const front = next.at(-1) ?? first
      if (this.covers.isLoading(front.place.book) && now - front.since < PICTURE_MS) break
      // Only the front of a stack is visible. A picture that comes later fades in over the title.
      this.covers.drawTitle(front.place.book)
      const isShown = this.onEmerge(first.place, first.isMany)
      for (const { place } of next) this.queue.delete(place.book.itemId)
      hasChanged = true
      if (!isShown) {
        // The user looks at other shelves. The books are on theirs without a flight.
        const near = this.boards.nearView()
        for (const { place } of next) if (near.has(place.book.itemId)) this.add(place)
        continue
      }
      const actors = next.map(({ place }) => this.add(place))
      const load = new Load(first.drawer, actors)
      for (const actor of actors) {
        actor.emerge(load, seconds)
        actor.isSilent = first.isMany
        this.wake(actor)
      }
      this.leftDrawer += next.length
      const { x, area, board } = first.place
      const isNear = Math.abs(x - first.drawer.x) < NEAR_MM && this.floorOf({ area, board }) - first.drawer.top < NEAR_MM
      this.nextStart = this.clock + (tokens['motion.emerge-pause'] / 1000) * (isNear ? 2 : 1)
    }
    if (hasChanged) this.mount()
  }

  /** Books go back into the drawer. The books that stand together go together. */
  private takeIn(stored: Actor[], drawer: DrawerSpace) {
    this.returning = null
    this.materials.book.uDrawer.value = drawer.bottom
    this.hadBooksInDrawer = true
    const byId = new Map(stored.map((actor) => [actor.place.book.itemId, actor]))
    const places = stored.map(({ place }) => place).sort((a, b) => a.area.localeCompare(b.area) || a.board - b.board || a.x - b.x)
    // The books that are still on their way turn around at once. The other ones stay behind them.
    const pause = tokens['motion.emerge-pause'] / 1000
    const onWay = stored.filter((actor) => actor.isEmerging)
    const start = Math.max(0, ...onWay.map((actor) => pause - actor.lead))
    const isOnWay = new Set(onWay.map((actor) => actor.place))
    const groups = [...inLoads(places.filter((place) => isOnWay.has(place))), ...inLoads(places.filter((place) => !isOnWay.has(place)))]
    let order = 0
    groups.forEach((group) => {
      const [first] = group
      const delay = first && isOnWay.has(first) ? 0 : start + order++ * pause
      const actors = group.flatMap(({ book }) => byId.get(book.itemId) ?? [])
      const load = new Load(drawer, actors)
      for (const actor of actors) {
        actor.store(load, delay, this.floorOf(actor.place))
        this.wake(actor)
      }
    })
  }

  /** The other books of the rows can move now. */
  private endHold() {
    this.isHolding = false
    for (const actor of this.actors.values()) {
      if (actor.mode !== 'shelf') continue
      actor.x.aim(actor.place.x)
      actor.shift.aim(0)
      if (!actor.x.isAtRest || !actor.shift.isAtRest) this.wake(actor)
    }
    this.relax()
    this.onOut()
  }

  /** Gives a book its new place. Returns `true` when the book must leave its board for it. */
  private follow(actor: Actor, place: Place, wasHeld: boolean, hasOtherShelves: boolean): boolean {
    const old = actor.place
    const { itemId } = place.book
    actor.place = place
    if (actor.mode === 'hand' && itemId === this.heldId) return false
    // A book from the crate goes back like one from the hand.
    if (actor.isStored) {
      actor.comeBack()
      this.wake(actor)
      return false
    }
    if (wasHeld || actor.mode === 'hand' || actor.isGiven) {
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
    if (!this.isHolding) actor.x.aim(place.x)
    if (old.board !== place.board) {
      actor.shift.jump(actor.shift.value + (place.board - old.board) * this.row)
      if (!this.isHolding) actor.shift.aim(0)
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
      const { wanted } = this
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
      if (cover?.state === 'ready' && actor.cover.isAtRest) {
        actor.cover.jump(1)
        actor.picture = cover.url
      }
      if (actor.text.isAtRest) actor.text.jump(this.atlas.find(book)?.isPainted ? 1 : 0)
      actor.isAway = book.itemId === this.awayId
      actor.hasFocus = book.itemId === this.focusedId
    }
    this.instances.fill(this.actors.values())
    this.relax()
    if (this.moving.size + this.queue.size > 0) this.motor.start(this.step)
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
        const { book } = actor.place
        if (!this.covers.isReady(book)) continue
        const picture = this.covers.request(book)?.url ?? null
        if (actor.cover.target === 1 && actor.picture === picture) continue
        actor.picture = picture
        actor.cover.jump(0)
        actor.cover.aim(1)
        this.instances.writePictures(actor)
        this.wake(actor)
      }
    }
    this.instances.uploadPictures()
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
    this.clock += seconds
    this.release(seconds)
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
    if (this.isHolding && ![...this.moving].some(({ isInGap }) => isInGap)) this.endHold()
    const { hasBooksInDrawer } = this
    if (this.hadBooksInDrawer && !hasBooksInDrawer) this.onDrawerFree()
    this.hadBooksInDrawer = hasBooksInDrawer
    this.instances.uploadTraits()
    this.uploadMatrices()
    return this.moving.size + this.queue.size > 0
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
    if (this.isHolding) return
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
