import type { BookView } from 'art-library-client'
import { Matrix4, Vector3, type Group, type Ray } from 'three'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import type { Materials } from '../materials/materials.ts'
import type { Motor } from '../springs.ts'
import { Actor, LANE_MM, OUT_MM, drawnWidth, type Area, type DrawerSpace, type Gate, type Place, type Region, type RunningShuffle } from './Actor.ts'
import { BookInstances } from './BookInstances.ts'
import { Boards, isSamePlace, type Opening } from './Boards.ts'
import type { CoverShelf } from './CoverShelf.ts'
import { leansBeside, pushNeighbors, type NeighborOf } from './neighbors.ts'
import type { Pose } from './pose.ts'
import { hasGap, moveRow, stayers, type RowBook, type Sides } from './rowSpace.ts'
import { FRONT_MM, planShuffle, reachBeside, type Mover } from './shuffle.ts'
import type { SpineAtlas } from './SpineAtlas.ts'

/** The books of the library on their boards. */
export interface Arrangement {
  boards: Record<Area, Place[][]>
  openings: Record<Area, Opening>
  /** The book in the hand of the user. */
  heldId: string | null
  /** When the duster is past a place, in seconds. It is 0 for a place that the duster doesn't touch. */
  dustedAt: (x: number, y: number) => number
}

const RADIANS = Math.PI / 180
/** A group of books waits for an earlier book only this long, in seconds, so no mistake can stop it forever. */
const MAX_WAIT = 10
/** Each book in the crate stays for this time, like the slip that gives it back. */
const GIVEN_MS = 8000
/** A single book has one of these lanes, unless many books change their places at the same time. */
export const MOST_LANES = 3
/** The front of the crate with its tag is behind this depth. */
export const BEFORE_CRATE_MM = 86
/** With many new books, only one of them in this time makes a sound. */
const THUD_MS = 320
/** A new book waits this long for the picture of its cover, so it doesn't change on its way. */
const PICTURE_MS = 1200
/** So many books come out of a drawer or go back at the usual speed. With more of them, the same motion plays faster. */
const CALM_BOOKS = 10
const MOST_SPEED = 3
/** The boards above and below the view whose texts are planned at rest. */
const AHEAD_BOARDS = 12
/** More than the width of the room. */
const FAR_MM = 10_000

/** The book of the reader, for the books on the shelf. */
export interface PulledPlace {
  /** The book while a part of it is in its row, or `null`. */
  inRow: RowBook | null
  /** The height of its foot. */
  y: number
  isMoving: boolean
}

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
  /** The frame that answers the reader has no slow work, so the texts of the new boards wait for the next one. */
  private isPaintLater = false
  /** The first texts are there before their books are visible. */
  private isTextMissing = true
  private hoveredId: string | null = null
  private focusedId: string | null = null
  private heldId: string | null = null
  private awayId: string | null = null
  private giving: { place: Place; pose: Pose; top: number } | null = null
  /** The book in the crate that the user can take back. */
  private givenId: string | null = null
  private givenAt = 0
  private readonly givenTimers = new Map<string, ReturnType<typeof setTimeout>>()
  /** The books that change their places together. */
  private shuffle: RunningShuffle | null = null
  private order = 0
  /** The book of the reader. It is in its gap, in front of the shelf, or in front of the reader. */
  private pulled: PulledPlace | null = null
  private pulledOrder = 0
  private dustedAt: Arrangement['dustedAt'] = () => 0
  /** The drawer that the books of a list come from. */
  private listDrawer: DrawerSpace | null = null
  /** The single new book that comes with a later change of the library. */
  private expected: { book: BookView; drawer: DrawerSpace } | null = null
  /** The index card of a new book is still on its way into the drawer. */
  private isBlocked = false
  /** The new books that are still in the drawer, by their IDs. */
  private readonly queue = new Map<string, NewBook>()
  /** The books that go back into their drawer with the next change of the library. */
  private returning: { itemIds: ReadonlySet<string>; drawer: DrawerSpace } | null = null
  private isTakingOut = false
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
  /** A card stands in front of the book, so its head can't come out of the row. */
  isBehindCard: (actor: Actor) => boolean = () => false
  /** A card stands over the drawer. */
  isCovered: (drawer: DrawerSpace) => boolean = () => false
  /** The shelves of an area are on their way. */
  isTraveling: (area: Area) => boolean = () => false
  /** A book landed in the crate. */
  onGiven: (weight: number) => void = () => undefined
  /** How far the pulled book is out of its gap, from 0 to 1. */
  private openness = 0

  /** @param row the height of a board with its books */
  constructor(materials: Materials, atlas: SpineAtlas, covers: CoverShelf, motor: Motor, row: number, sides: Record<Area, readonly Sides[]>) {
    this.materials = materials
    this.atlas = atlas
    this.covers = covers
    this.motor = motor
    this.row = row
    this.boards = new Boards(row, sides)
    this.instances = new BookInstances(materials, atlas, covers)
    this.group = this.instances.group
    materials.covers.value = covers.texture
    materials.book.uSpace.value = row - tokens['size.plank']
    covers.onReady = () => {
      this.motor.start(this.paintCovers, true)
    }
  }

  /** Puts the books on the boards. A book with a new place goes there from its old one. */
  arrange({ boards, openings, heldId, dustedAt }: Arrangement, density: number) {
    this.dustedAt = dustedAt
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
    const { wanted, returning } = this
    this.returning = null
    const stored: Actor[] = []
    const first: Actor[] = []
    const dropped: Actor[] = []
    // The books that go to another board, or past another book, with their old places when these aren't near the view.
    const flying = new Map<Actor, Place | undefined>()
    const sliding = new Map<string, Actor[]>()
    for (const actor of this.actors.values()) {
      const { itemId } = actor.place.book
      const place = this.boards.of(itemId)
      wanted.delete(itemId)
      if (!place) {
        if (itemId === heldId || actor.isGiven) continue
        if (itemId === this.giving?.place.book.itemId) {
          actor.give(this.giving.pose, this.giving.top)
          this.giving = null
          this.launch(actor)
          continue
        }
        // The library can change again while a book is on its way back into the drawer.
        if (actor.isStored) continue
        if (returning?.itemIds.has(itemId) && (actor.isEmerging || this.boards.isInView(actor.place))) {
          stored.push(actor)
          continue
        }
        if (this.boards.isNearView(actor.place) && !isFirst) {
          actor.leave()
          actor.isCut = !this.boards.isInView(actor.place)
          this.launch(actor)
        } else this.remove(actor)
        continue
      }
      const way = this.follow(actor, place, itemId === held)
      if (way === 'fly') flying.set(actor, undefined)
      else if (way === 'drop') dropped.push(actor)
      else if (way === 'slide') {
        const key = `${place.area} ${String(place.board)}`
        sliding.set(key, [...(sliding.get(key) ?? []), actor])
      }
    }
    if (returning) this.takeIn(stored, returning.drawer)
    for (const row of sliding.values()) this.slide(row, flying)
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
        if (this.boards.isInView(place)) flying.set(actor, old)
      } else if (this.boards.isInView(place)) {
        actor.arrive(this.floorOf(place))
        this.launch(actor)
      }
    }
    if (flying.size > 0) this.shuffleBooks(flying)
    // The other books make room before a book from the hand goes in.
    for (const actor of dropped) {
      if (actor.isRiding) continue
      if (actor.isGiven) this.takeLane(actor)
      this.limitTip(actor)
      actor.drop(this.floorOf(actor.place))
      this.launch(actor)
    }
    // The library arrived: the books slide in, one board after the other, from the left to the right.
    first.sort((a, b) => a.place.board - b.place.board || a.place.x - b.place.x)
    first.forEach((actor, order) => {
      actor.arrive(this.floorOf(actor.place), (order / Math.max(1, first.length)) * (tokens['motion.arrival'] / 1000))
      actor.isSilent = true
      this.launch(actor)
    })
    if (heldId !== null && heldId !== held) this.lift(heldId)
    this.wakeFlights()
    this.mount()
  }

  /** All books are out of the view, and they belong to a reader who left. */
  forget() {
    // A book that goes down in the crate goes on, and it leaves by itself.
    for (const actor of [...this.actors.values()]) if (!actor.isGiven) this.remove(actor)
    this.boards.set({ bookcase: [], cart: [] }, this.boards.openings)
    this.hasBooks = false
    this.heldId = this.awayId = this.hoveredId = this.focusedId = null
    this.giving = null
    this.shuffle = null
    this.queue.clear()
    this.expected = this.listDrawer = this.returning = null
    this.mount()
    // The step says that the drawer of the catalog is free.
    this.motor.start(this.step)
  }

  /** A book is on its way to a board. */
  get isFlying(): boolean {
    return [...this.moving].some((actor) => actor.mode === 'flight' && !actor.isGiven)
  }

  /** The new books come out of this drawer, or `null` when none come. */
  expectList(drawer: DrawerSpace | null) {
    this.listDrawer = drawer
  }

  expectBook(expected: { book: BookView; drawer: DrawerSpace } | null) {
    this.expected = expected
  }

  /** While something else moves in the drawer, the new book waits. */
  block(isBlocked: boolean) {
    this.isBlocked = isBlocked
  }

  /** The next change of the library takes these books away, and the ones in the view go into the drawer. */
  sendBack(itemIds: readonly string[], drawer: DrawerSpace): boolean {
    if (!itemIds.some((itemId) => this.actors.has(itemId))) return false
    this.returning = { itemIds: new Set(itemIds), drawer }
    return true
  }

  /** Books wait in their rows for their way back into the drawer. */
  get isReturning(): boolean {
    return this.returning !== null || this.isTakingOut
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

  /** The next new book leaves the drawer when no other book is in it or over it. */
  private release() {
    const now = performance.now()
    let hasChanged = false
    while (this.queue.size > 0) {
      // A single book doesn't wait for the rest of a list. The books for the visible boards are next, so the shelves travel less.
      const waiting = [...this.queue.values()]
      const next = waiting.find(({ isMany }) => !isMany) ?? waiting.find(({ place }) => this.boards.isInView(place)) ?? waiting[0]
      if (!next || (this.isBlocked && !next.isMany)) break
      const { place, drawer, isMany, since } = next
      const { book } = place
      // Books that wait for a free way across the shelves go before the next new one.
      if (!prefersReducedMotion() && (this.shuffle?.time === 0 || [...this.actors.values()].some((actor) => actor.isOver(drawer)))) break
      if (this.covers.isLoading(book) && now - since < PICTURE_MS) break
      this.covers.drawTitle(book)
      const isShown = this.onEmerge(place, isMany)
      this.queue.delete(book.itemId)
      hasChanged = true
      if (!isShown) {
        // The user looks at other shelves, so nobody could see the flight.
        if (this.boards.nearView().has(book.itemId)) this.add(place)
        continue
      }
      const actor = this.add(place)
      actor.isSilent = isMany
      this.limitTip(actor)
      actor.emerge(drawer, speedFor(this.queue.size))
      this.launch(actor)
    }
    if (hasChanged) this.mount()
  }

  /** Books go back into the drawer, one after the other. A book on its way turns around at once. */
  private takeIn(stored: Actor[], drawer: DrawerSpace) {
    this.materials.book.uDrawer.value = drawer.bottom
    this.hadBooksInDrawer = true
    this.isTakingOut = true
    stored.sort((a, b) => Number(b.isEmerging) - Number(a.isEmerging) || a.place.area.localeCompare(b.place.area) || a.place.board - b.place.board || a.place.x - b.place.x)
    for (const actor of stored) {
      this.limitTip(actor)
      actor.store(drawer, speedFor(stored.length))
      this.launch(actor)
    }
    this.motor.start(this.step)
  }

  /** A later flight waits for an earlier one that crosses its way. */
  private launch(actor: Actor) {
    actor.order = ++this.order
    this.wake(actor)
  }

  /** Gives a book its new place. Returns how it goes there. */
  private follow(actor: Actor, place: Place, wasHeld: boolean): 'stay' | 'slide' | 'fly' | 'drop' {
    const old = actor.place
    const { itemId } = place.book
    actor.place = place
    if (actor.mode === 'hand' && itemId === this.heldId) return 'stay'
    if (actor.isStored) {
      if (actor.comeBack()) this.launch(actor)
      else actor.settle(this.floorOf(place))
      return 'stay'
    }
    // The way from the drawer goes to the place that the book has when it is in front of the shelves.
    if (actor.isEmerging && actor.isAtDrawer) return 'stay'
    // A book from the crate goes back like one from the hand.
    if (wasHeld || actor.mode === 'hand' || actor.isGiven) {
      this.forgetGiven(itemId)
      return 'drop'
    }
    if (actor.isAway) {
      actor.settle(this.floorOf(place))
      return 'stay'
    }
    // A book in front of the shelf gets a new way together with the other ones.
    if (actor.mode === 'flight') {
      if (isSamePlace(old, place)) return 'stay'
      return actor.isAtCrate ? 'drop' : 'fly'
    }
    return old.area === place.area && old.board === place.board ? 'slide' : 'fly'
  }

  /** The books of a board that keep their order slide along it. The other ones must pass in front of them. */
  private slide(row: Actor[], flying: Map<Actor, Place | undefined>) {
    if (row.every((actor) => actor.x.target === actor.place.x)) return
    if (row.some(({ place }) => !this.boards.isInView(place))) {
      for (const actor of row) {
        actor.settle(this.floorOf(actor.place))
        this.wake(actor)
      }
      return
    }
    row.sort((a, b) => a.place.x - b.place.x)
    const staying = stayers(row.map((actor) => actor.x.value))
    row.forEach((actor, index) => {
      if (!staying.has(index)) {
        flying.set(actor, undefined)
        return
      }
      if (actor.x.target === actor.place.x) return
      actor.x.aim(actor.place.x)
      this.wake(actor)
    })
  }

  /** Plans the ways of all books that go to other places now, also of the ones that are on their way already. */
  private shuffleBooks(flying: Map<Actor, Place | undefined>) {
    for (const actor of this.actors.values()) if ((actor.isRiding || actor.isInFront) && !flying.has(actor)) flying.set(actor, undefined)
    const { row } = this
    const riders: { actor: Actor; mover: Mover; isDeparting: boolean; isHidden: boolean }[] = []
    for (const [actor, old] of flying) {
      const { place } = actor
      const to = { ...actor.goalAt(this.floorOf(place)) }
      const from = { ...actor.pose }
      const isDeparting = !this.boards.isInView(place)
      // A book comes from a hidden board, or goes to one, straight up or down behind the edge of the opening.
      const hidden = old ?? (this.isShown(place.area, from.y, row - tokens['size.plank']) ? null : { board: this.boardAt(place.area, from.y) })
      if (isDeparting && hidden) {
        actor.settle(this.floorOf(place))
        this.wake(actor)
        continue
      }
      const rows = this.boards.rowsOf(place.area) + 1
      if (hidden) Object.assign(from, to, { y: to.y + (hidden.board < place.board ? rows : -rows) * row })
      if (isDeparting) Object.assign(to, from, { y: from.y + (this.boardAt(place.area, from.y) > place.board ? rows : -rows) * row, tip: 0, yaw: 0 })
      const { thicknessMm: thickness, heightMm: height } = place.book
      riders.push({ actor, isDeparting, isHidden: hidden !== null, mover: { from, to, thickness, height, width: drawnWidth(place.book), isOut: !hidden && actor.mode === 'flight' && from.z > actor.rest + OUT_MM } })
      if (hidden) Object.assign(actor.pose, from)
    }
    if (riders.length === 0) return
    // Between the bookcase and the cart, the books pass in front of the crate.
    const isAcross = riders.some(({ mover: { from, to } }) => this.sideOf(from.x) !== this.sideOf(to.x) || this.sideOf(from.x) === 'aisle')
    const plan = planShuffle(riders.map(({ mover }) => mover), (mover) => this.dustedAt(mover.from.x + mover.thickness, mover.from.y), isAcross ? BEFORE_CRATE_MM : FRONT_MM)
    const lanes = Math.ceil(plan.depth / LANE_MM)
    const shuffle: RunningShuffle = { ...plan, lanes, time: 0, waited: 0, order: ++this.order, isAsleep: false }
    this.shuffle = shuffle
    this.tipOutAgain()
    riders.forEach(({ actor, mover, isDeparting, isHidden }, index) => {
      const track = plan.tracks[index]
      if (!track) return
      // Nobody sees how a book leaves a hidden board, and a travel can bring another board there.
      if (isHidden) mover.from.z = actor.pose.z = track.lane
      actor.join({ shuffle, track, from: mover.from, to: mover.to, isDeparting })
      actor.isCut = isDeparting || Math.abs(mover.from.y - mover.to.y) > row * this.boards.rowsOf(actor.place.area) || !this.isInside(actor)
      actor.order = shuffle.order
      this.wake(actor)
    })
    // The book in the hand gives way to the reader.
    const { held } = this
    if (held && held.lane < lanes) {
      held.setLane(lanes)
      this.wake(held)
    }
  }

  private sideOf(x: number): Area | 'aisle' {
    if (x > (this.boards.sides.cart[0]?.left ?? 0) - 1) return 'cart'
    return x < (this.boards.sides.bookcase.at(-1)?.right ?? 0) ? 'bookcase' : 'aisle'
  }

  /** The depth in front of all books that are on their way, or 0. */
  get front(): number {
    const depths = [...this.actors.values()]
      .filter((actor) => actor.mode === 'hand' || actor.mode === 'flight')
      .map((actor) => (actor.isRiding ? actor.pose.z : Math.max(actor.pose.z, actor.laneZ)) + 30)
    return Math.max(0, ...depths)
  }

  /** The number of the board at a height. */
  private boardAt(area: Area, y: number): number {
    return Math.round((this.floorOf({ area, board: 0 }) - y) / this.row)
  }

  /** The whole book is in the opening, now and at the end of its way. */
  private isInside(actor: Actor): boolean {
    const { top, bottom } = this.boards.openings[actor.place.area]
    return [actor.pose, actor.end].every(({ y }) => y > bottom - 1 && y + actor.place.book.heightMm < top + 1)
  }

  /** A part of a book at this height is visible. */
  private isShown(area: Area, y: number, height: number): boolean {
    const { top, bottom } = this.boards.openings[area]
    return y < top - 1 && y + height > bottom + 1
  }

  private add(place: Place): Actor {
    const actor = new Actor(place, this.floorOf(place), this.row - tokens['size.plank'])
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
    const { distance, hasMoved, hasNewRange, hasNewStop } = this.boards.scroll(area, position, stop)
    if (hasNewStop && stop !== null) this.requestTexts()
    if (!hasMoved) return
    if (hasNewRange) {
      const { wanted } = this
      for (const [itemId, actor] of this.actors) if (!wanted.delete(itemId) && !this.isBusy(actor)) this.remove(actor)
      for (const place of wanted.values()) this.add(place)
      this.mount()
    }
    let hasNewTraits = false
    for (const actor of this.actors.values()) {
      if (actor.place.area !== area) continue
      actor.travelWith(distance)
      // The furniture cuts a book that leaves the opening with its board.
      if ((actor.isRiding || actor.isGoingIn) && !actor.isCut && !this.isInside(actor)) {
        actor.isCut = true
        this.instances.writeTraits(actor)
        hasNewTraits = true
      }
      if (actor.mode === 'shelf') actor.settleHeight(this.floorOf(actor.place))
      else if (actor.mode === 'crate') continue
      this.instances.writeMatrices(actor)
    }
    if (hasNewTraits) this.instances.uploadTraits()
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
      this.atlas.paint(Infinity)
    }
    if (this.atlas.hasWork) {
      this.isPaintLater = true
      this.motor.start(this.paint)
    }
    this.showTexts()
  }

  /** The books that a travel of the shelves brings next. */
  get ahead(): BookView[] {
    return this.boards.around(AHEAD_BOARDS)
  }

  /** Draws some of the missing texts in each frame. */
  private readonly paint = (seconds: number): boolean => {
    if (this.isPaintLater) {
      this.isPaintLater = false
      return true
    }
    if (this.atlas.paint(seconds)) this.showTexts()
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
    let isGone = false
    this.release()
    this.runShuffle(seconds)
    this.giveWay()
    const rows = new Set<Place>()
    const states = new Map<Actor, ReturnType<Actor['step']>>()
    // The books in front of the shelf move first. The ones on the boards then see which space is free.
    for (const isOnShelf of [false, true]) {
      for (const actor of this.moving) {
        if ((actor.mode === 'shelf') !== isOnShelf || states.has(actor)) continue
        states.set(actor, actor.step(seconds, this.floorOf(actor.place), this.isOpen))
        if (isOnShelf) rows.add(actor.place)
      }
    }
    this.fitRows(rows, seconds)
    for (const [actor, state] of states) {
      if (state === 'rest') {
        actor.rememberPlace()
        this.moving.delete(actor)
      }
      if (state === 'landed') this.land(actor)
      if (state === 'given') {
        this.onGiven(actor.weight)
        if (actor.mustSink) actor.sink(true)
      }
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
    this.instances.uploadTraits()
    this.uploadMatrices()
    if (this.isTakingOut && ![...this.moving].some(({ isInGap }) => isInGap)) {
      this.isTakingOut = false
      this.onOut()
    }
    const { hasBooksInDrawer } = this
    if (this.hadBooksInDrawer && !hasBooksInDrawer) this.onDrawerFree()
    this.hadBooksInDrawer = hasBooksInDrawer
    return this.moving.size + this.queue.size > 0
  }

  /** The common clock of the books that change their places together. It starts when no earlier book is in their way. */
  private runShuffle(seconds: number) {
    const { shuffle } = this
    if (!shuffle) return
    if (![...this.actors.values()].some((actor) => actor.isRiding)) {
      this.shuffle = null
      this.tipOutAgain()
      return
    }
    if (prefersReducedMotion()) shuffle.time = Infinity
    if (shuffle.time > 0) {
      shuffle.time += seconds
      return
    }
    shuffle.isAsleep = this.isPulledFirst(shuffle.order) && this.pulled?.isMoving === false
    if (shuffle.isAsleep) return
    const isBlocked =
      this.isPulledFirst(shuffle.order) ||
      [...this.actors.values()].some((actor) => {
        if (!isAlone(actor)) return false
        if (actor.isComingOut || actor.isAtDrawer) return true
        // A book that is still in its row takes a lane in front of this group later.
        if (actor.mode === 'flight' && actor.isBehind && !actor.hasLane) return false
        // The hand comes out first, unless a book of the last plan is still in front of it.
        if (actor.mode === 'hand') return !actor.isInLane && !this.isBehindRider(actor)
        return (!actor.isGiven || (actor.isPassing && actor.lane < shuffle.lanes)) && actor.order < shuffle.order
      })
    shuffle.waited += seconds
    if (!isBlocked || (shuffle.waited > MAX_WAIT && !this.isPulledFirst(shuffle.order))) shuffle.time = seconds
  }

  /** A book in front of its gap and a book behind it would wait for each other, so the front one goes further out. */
  private giveWay() {
    const behind = [...this.moving].filter((actor) => actor.isBehind)
    if (behind.length === 0) return
    for (const front of this.moving) {
      if (!front.isWaitingForGap) continue
      const region = this.regionOf(front.pose, front)
      for (const actor of behind) {
        if (!isMeeting(region, this.regionOf(actor.pose, actor))) continue
        front.isGivingWay = true
        front.lane = Math.max(front.lane, actor.lane + 1)
      }
    }
  }

  /** A book that stopped on its way in front of the shelf covers this one. */
  private isBehindRider(actor: Actor): boolean {
    const region = this.regionOf(actor.pose, actor)
    return [...this.actors.values()].some((other) => other.isRiding && other.pose.z > other.rest + OUT_MM && isMeeting(region, this.regionOf(other.pose, other)))
  }

  private isPulledFirst(order: number): boolean {
    return this.pulled !== null && this.pulledOrder < order
  }

  /** The way of a flying book is free. */
  private readonly isOpen = (actor: Actor, gate: Gate): 'open' | 'wait' | 'sleep' => {
    if (gate !== 'column' && this.isPulledFirst(actor.order)) return gate === 'start' ? 'sleep' : 'wait'
    if (gate === 'start') return 'open'
    if (gate === 'still') return this.isTraveling(actor.place.area) ? 'wait' : 'open'
    if (gate === 'drawer') return this.isDrawerOpen(actor) ? 'open' : 'wait'
    if (gate === 'column' && !actor.isClear && !this.takeLane(actor)) return 'wait'
    if (gate === 'side') return this.shuffle || [...this.actors.values()].some((other) => other !== actor && isAlone(other) && other.lane < actor.lane) ? 'wait' : 'open'
    const region = this.regionOf(actor.pose, actor)
    for (const other of this.actors.values()) {
      if (other === actor || other.mode === 'shelf' || other.mode === 'crate' || other.isGoingIn) continue
      if (gate === 'column' && other.isGivingWay && other.pose.z - other.width > actor.laneZ) continue
      if (gate === 'column' && other.isRiding && isAlone(actor) && this.shuffle) {
        // A running shuffle doesn't stop, and one that waits only has some books in front of the shelf.
        const isInWay = this.shuffle.time > 0 ? isMeeting(region, this.regionOf(other.pose, other, other.end)) : other.pose.z > other.rest + OUT_MM && isMeeting(region, this.regionOf(other.pose, other))
        if (isInWay) return 'wait'
        continue
      }
      // A book that is still in its row takes its lane later, in front of the books that are out now.
      if (actor.isClear && other.isBehind && !other.isComingOut && !other.hasLane) continue
      // A book in a lane nearer to the shelf is in the way, also when its flight is a later one.
      if (isAlone(other) && isAlone(actor) ? other.lane >= actor.lane : other.order >= actor.order) continue
      const isHeld = other.mode === 'hand'
      if (isMeeting(region, this.regionOf(other.pose, other, isHeld ? other.pose : other.end))) return isHeld && actor.mode !== 'hand' ? 'sleep' : 'wait'
    }
    if (gate === 'crate') return [...this.actors.values()].some((other) => other !== actor && other.isGiven && isBeside(other, actor)) ? 'wait' : 'open'
    if (gate === 'column') return 'open'
    const { book } = actor.place
    const own = { x: actor.place.x, lean: actor.place.placed.leanDegrees * RADIANS, thickness: book.thicknessMm, height: book.heightMm }
    const [left, right]: [RowBook[], RowBook[]] = [[], []]
    for (const { book: beside, placeX } of this.rowOf(actor.place)) if (beside.owner !== actor) (placeX < own.x ? left : right).push(beside)
    return hasGap(own, left, right) ? 'open' : 'wait'
  }

  /** No other book is over the drawer of this one, and none passes there near the shelves. */
  private isDrawerOpen(actor: Actor): boolean {
    const { drawerRegion: region, drawer } = actor
    if (!region || !drawer) return true
    if (this.isCovered(drawer)) return false
    return ![...this.actors.values()].some((other) => {
      if (other === actor) return false
      // The way back goes through the lanes behind this one.
      if (actor.isStored && actor.isClear && isAlone(other) && !other.isAtDrawer && (other.isClear || other.hasLane) && other.lane < actor.lane) return true
      const theirs = other.isAtDrawer ? other.drawerRegion : other.isRiding ? this.regionOf(other.pose, other, other.end) : null
      return theirs !== null && isMeeting(region, theirs)
    })
  }

  /** The part of the front that a book covers on its way from one point to another one. */
  private regionOf(pose: Pose, { place: { book }, width }: Actor, end: { x: number; y: number } = pose): Region {
    const beside = book.heightMm * Math.abs(Math.sin(pose.lean))
    return {
      left: Math.min(pose.x, end.x) - beside,
      right: Math.max(pose.x, end.x) + book.thicknessMm + beside + reachBeside(width, pose.yaw),
      bottom: Math.min(pose.y, end.y),
      top: Math.max(pose.y, end.y) + book.heightMm,
    }
  }

  /** The books on a board and the ones that are half in it, with the places where they belong. */
  private rowOf(place: Place): { book: RowBook & { owner: Actor | null }; placeX: number }[] {
    const row: { book: RowBook & { owner: Actor | null }; placeX: number }[] = []
    const floor = this.floorOf(place)
    for (const actor of this.actors.values()) {
      if (actor.isAway) continue
      if (actor.mode === 'shelf' ? actor.place.area === place.area && actor.place.board === place.board : isInBoard(actor, floor)) row.push({ book: { ...actor.rowBook, owner: actor }, placeX: actor.mode === 'shelf' ? actor.place.x : actor.rowBook.x })
    }
    const inRow = this.pulled?.inRow
    if (inRow && Math.abs((this.pulled?.y ?? 0) - floor) < NEAR_FLOOR_MM) row.push({ book: { ...inRow, owner: null }, placeX: inRow.x })
    return row
  }

  /** Stops the books of the rows before they are in each other. */
  private fitRows(places: ReadonlySet<Place>, seconds: number) {
    const seen = new Set<string>()
    for (const place of places) {
      const key = `${place.area} ${String(place.board)}`
      if (seen.has(key)) continue
      seen.add(key)
      const row = this.rowOf(place).map(({ book }) => book).sort((a, b) => a.x - b.x)
      for (const sides of this.boards.sides[place.area]) {
        const inside = row.filter(({ x, thickness }) => x + thickness / 2 > sides.left && x + thickness / 2 < sides.right)
        moveRow(inside, sides)
        for (const book of inside) {
          if (book.isFixed || !book.owner || !this.moving.has(book.owner)) continue
          const { owner } = book
          if (!owner.fit(book, seconds, this.floorOf(owner.place))) {
            owner.settle(this.floorOf(owner.place))
          }
        }
      }
    }
  }

  /**
   * The next change of the library takes this book away, and it goes into the crate.
   *
   * @param pose its place in the crate
   * @param top the height where a book passes the upper edge of the crate
   */
  give(place: Place, pose: Pose, top: number) {
    this.giving = { place, pose, top }
    this.keepGiven(place.book.itemId)
  }

  /** The user can take only the last book back. The slip ends its time, and an older book stays until its own time is over. */
  private keepGiven(itemId: string) {
    const { givenId: older } = this
    this.givenId = itemId
    if (older !== null && older !== itemId) {
      this.givenTimers.set(older, setTimeout(() => { this.sink(older) }, Math.max(0, this.givenAt + GIVEN_MS - performance.now())))
    }
    this.givenAt = performance.now()
  }

  private forgetGiven(itemId: string) {
    clearTimeout(this.givenTimers.get(itemId))
    this.givenTimers.delete(itemId)
    if (this.givenId === itemId) this.givenId = null
  }

  /** The book in the crate, while the user can take it back. An older one can still be there. */
  get given(): BookView | null {
    const actor = this.givenId === null ? undefined : this.actors.get(this.givenId)
    return this.giving?.place.book ?? (actor?.isGiven && !actor.isSinking ? actor.place.book : null)
  }

  /** The books in the crate and on their way into it, from the oldest to the newest one. */
  get inCrate(): { itemId: string; thickness: number; x: number; isSinking: boolean }[] {
    return [...this.actors.values()]
      .filter((actor) => actor.isGiven)
      .sort((a, b) => a.order - b.order)
      .map((actor) => ({ itemId: actor.place.book.itemId, thickness: actor.place.book.thicknessMm, x: actor.cratePose.x, isSinking: actor.isSinking }))
  }

  /** The graphics card started again, and the book in the crate wasn't in its place in the library. */
  standInCrate(place: Place, pose: Pose, top: number) {
    const actor = this.add(place)
    actor.stand(pose, top)
    this.keepGiven(place.book.itemId)
    this.atlas.request([place.book], [])
    this.motor.start(this.paint)
    this.mount()
    this.wake(actor)
  }

  /** The user can't take the book back anymore. */
  sinkGiven() {
    if (this.givenId !== null && !this.giving) this.sink(this.givenId)
  }

  /** The reader left, so no book in the crate can come back. */
  sinkAll() {
    for (const { itemId } of this.inCrate) this.sink(itemId)
  }

  /** The book goes down in the crate and is gone. @param isFast another book needs its space */
  sink(itemId: string, isFast = false) {
    const actor = this.actors.get(itemId)
    this.forgetGiven(itemId)
    if (!actor?.isGiven || actor.isSinking) return
    actor.sink(isFast)
    this.wake(actor)
  }

  private land(actor: Actor) {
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
    this.limitTip(actor)
    // While other books pass in front of the row, no head comes out of it.
    const isOut = this.shuffle === null && !this.isBehindCard(actor) && (itemId === this.hoveredId || itemId === this.focusedId)
    actor.tip.aim(isOut ? Math.min(tokens['motion.tip'] * RADIANS, actor.mostTip) : 0)
    actor.pull.aim(actor.rest + (isOut ? 9 : 0))
    this.wake(actor)
  }

  /** The back of the head comes up when a book tips. It would go into the book that it leans on, or into a higher one that leans over it. */
  private limitTip(actor: Actor) {
    actor.tipLimit = Infinity
    for (const step of [1, -1]) {
      const other = this.neighborOf(actor, step)
      if (other?.mode !== 'shelf') continue
      const isOver = other.place.book.heightMm * Math.cos(other.lean.target) >= actor.place.book.heightMm
      const lean = Math.max(-actor.lean.target * step, isOver ? other.lean.target * step : 0)
      if (lean > 0) actor.tipLimit = Math.min(actor.tipLimit, Math.asin(Math.min(1, TIP_SLACK_MM / (actor.width * Math.tan(lean)))))
    }
  }

  /** Something in front of the books changed. */
  tipOutAgain() {
    for (const id of [this.hoveredId, this.focusedId]) if (id !== null) this.tipOut(id)
  }

  private lift(itemId: string) {
    const actor = this.actors.get(itemId)
    if (!actor) return
    this.takeLane(actor)
    this.limitTip(actor)
    actor.order = ++this.order
    actor.take()
    playSound('lift', { weight: actor.weight })
    this.wake(actor)
  }

  /**
   * A lane in front of all books that are on their way now, so a later book is never behind an earlier one.
   *
   * @returns `false` when the lane would be too near to the user, and the book waits in its row
   */
  private takeLane(actor: Actor): boolean {
    const lanes = [...this.actors.values()].map((other) => {
      if (other === actor || other.isGivingWay || !(other.isClear || (other.hasLane && !(actor.hasLane && other.order > actor.order)))) return 0
      // A book that came with other ones waits for its gap at their depth, not in a lane for a single book.
      const reached = other.isClear ? Math.ceil((other.pose.z - FRONT_MM) / LANE_MM) : 0
      if (other.isRiding) return reached
      return isAlone(other) ? Math.max(other.lane + 1, reached) : 0
    })
    const least = Math.max(1, this.shuffle?.lanes ?? 0)
    const lane = Math.max(least, ...lanes)
    // The other books also wait for a book that is half out of its row, so it can go one lane further.
    if (lane > Math.max(least, actor.isComingOut ? MOST_LANES + 1 : MOST_LANES) && !this.isLaneStuck(actor)) return false
    if (actor.lane !== lane) actor.setLane(lane)
    return true
  }

  /** All books in the lanes wait for their gaps. A book that is still in its row can be the reason, so it must come out. */
  private isLaneStuck(actor: Actor): boolean {
    return !this.shuffle && !actor.isAtDrawer && [...this.actors.values()].every((other) => other === actor || !other.isClear || !isAlone(other) || other.isWaitingForGap)
  }

  /** The flights that waited for the user look at their way again. */
  private wakeFlights() {
    for (const actor of this.actors.values()) if (actor.mode === 'flight') this.wake(actor)
  }

  /** The depth where the hand holds a book. */
  get handDepth(): number {
    return this.held?.laneZ ?? 0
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
    this.wakeFlights()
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
    if (itemId === null) {
      this.setOpenness(0)
      this.pulled = null
      // The flights that waited for the reader go on.
      this.wakeFlights()
    } else this.pulledOrder = ++this.order
  }

  /** The place of the book of the reader, in each frame in which it moves. */
  setPulled(pulled: PulledPlace) {
    this.pulled = pulled
    if (!pulled.inRow) return
    // The books beside it can wait for it.
    for (const actor of this.actors.values()) if (actor.mode === 'shelf' && !(actor.x.isAtRest && actor.lean.isAtRest)) this.wake(actor)
  }

  /** The book of the reader can start or come back: no other book is in front of its gap, and the gap is open. */
  isPulledFree(itemId: string, isBack: boolean): boolean {
    const actor = this.actors.get(itemId)
    if (!actor) return true
    if ([...this.moving].some((other) => other.mode === 'flight' && !other.isGiven && (other.order < this.pulledOrder || !isBack))) return false
    if (!isBack) return true
    const { x, placed, book } = actor.place
    const own = { x, lean: placed.leanDegrees * RADIANS, thickness: book.thicknessMm, height: book.heightMm }
    const row = this.rowOf(actor.place).filter(({ book: { owner } }) => owner !== null)
    return hasGap(own, row.filter(({ placeX }) => placeX < x).map(({ book }) => book), row.filter(({ placeX }) => placeX >= x).map(({ book }) => book))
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
      const target = actor.place.placed.leanDegrees * RADIANS + (leans?.get(actor) ?? 0)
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
    return { ...new Actor(place, this.floorOf(place), this.row - tokens['size.plank']).pose }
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
      phase: actor.phase,
      isSinking: actor.isAtCrate,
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
    for (const timer of this.givenTimers.values()) clearTimeout(timer)
    for (const motion of [this.step, this.paint, this.paintCovers]) this.motor.stop(motion)
    this.instances.dispose()
  }
}

/** Many books play the same motion faster. */
const speedFor = (count: number) => Math.min(MOST_SPEED, Math.max(1, count / CALM_BOOKS))

/** A tipped book can press this much on a book that leans over it. */
const TIP_SLACK_MM = 0.15
/** A foot this near to a board is on it. */
const NEAR_FLOOR_MM = 60

/** A part of the book is still in the row of this board. */
function isInBoard(actor: Actor, floor: number): boolean {
  return (actor.isGoingIn || actor.pose.z - actor.width < 0) && Math.abs(actor.pose.y - floor) < NEAR_FLOOR_MM
}

/** The book has its own way, and not the common one of a shuffle. */
function isAlone(actor: Actor): boolean {
  return actor.mode === 'hand' || (actor.mode === 'flight' && !actor.isRiding && !actor.isBehindLanes)
}

function isMeeting(first: Region, second: Region): boolean {
  return first.left < second.right && second.left < first.right && first.bottom < second.top && second.bottom < first.top
}

/** Two books in the crate need the same space. */
function isBeside(first: Actor, second: Actor): boolean {
  const [a, b] = [first.cratePose.x, second.cratePose.x]
  return a < b + second.place.book.thicknessMm - 0.2 && b < a + first.place.book.thicknessMm - 0.2
}
