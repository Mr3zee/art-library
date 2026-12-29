import type { BookcaseView, BookView } from 'art-library-client'
import type { Region } from '../books/Actor.ts'
import type { KeptBook } from '../books/ItemField.ts'
import { createPose } from '../books/pose.ts'
import type { Engine } from '../Engine.ts'
import { AREAS } from '../books/Boards.ts'
import { standInSpace, TROLLEY, trolleyRegion } from './trolleyPlan.ts'
import type { TrolleyWords } from './TrolleyObject.ts'

/** The books of one trip, by their bundles from the left. */
export type Load = readonly (readonly BookView[])[]

/** What the reader wants from the trolley. */
export interface Order {
  /** The reader called the trolley, and it stays until this is `false`. */
  isCalled: boolean
  /** The loads of the list, the one in the room first. A list without a book has none, and the trolley brings only the slip. */
  loads: readonly Load[]
  /** The words for a load. @param trip its number, from 1 @param trips the number of all loads */
  wordsOf: (trip: number, trips: number) => TrolleyWords
}

/** The books that the engine doesn't show yet at their new places, and the ones that come to boards out of the view. */
export interface Porting {
  waiting: ReadonlySet<string>
  unseen: ReadonlySet<string>
}

/** The reader sees so many loads of "All to …" go to their places book by book. The rest goes to boards out of the view (P-240). */
const LOADS_IN_VIEW = 2
/** Each book of a row of books goes so much faster than the one before it. */
const FASTER = 0.16
const MOST_PACE = 3

const NO_ORDER: Order = { isCalled: false, loads: [], wordsOf: () => ({ stencil: '', label: '' }) }
const idsOf = (load: Load | undefined) => (load ?? []).flat().map(({ itemId }) => itemId)

/**
 * Brings the loads of a list and sends the trolley away: after each load, with "Later", and when the reader wants something behind it (P-268).
 *
 * The library knows the new places of all books of "All to …" at once. The porter gives them to the room one after the other, so each book makes its way
 * from the deck. `arrange` tells which ones still wait.
 */
export class Porter {
  private readonly engine: Engine
  private order = NO_ORDER
  private loads: readonly Load[] = []
  /** The first load is on the deck, also while the trolley is out of the way. */
  private isLoaded = false
  /** The trolley out of the view has what it brings next, also when that is nothing. */
  private isPacked = false
  /** The books of each bundle on the deck, as the trolley brought them. */
  private bundles: readonly (readonly string[])[] = []
  /** The loads that left the deck since the reader called the trolley. */
  private done = 0
  /** The books that have a place in the library, without the one in the hand. */
  private placed: ReadonlySet<string> = new Set()
  /** The books of the loads that the room shows at their places. */
  private readonly released = new Set<string>()
  private readonly unseen = new Set<string>()
  /** Something needs the space behind the trolley. */
  private isAsked = false
  /** So many books left the deck in a row without the hand. */
  private inRow = 0
  /** The deck is empty, and no other load comes. */
  isEmpty = false
  /** `isEmpty` changed. */
  onChange: () => void = () => undefined
  /** The trolley must go while the slip can still be in front of the reader. */
  onLeave: () => void = () => undefined

  constructor(engine: Engine) {
    this.engine = engine
  }

  private get trolley() {
    return this.engine.objects.trolley
  }

  /** The reader still unpacks. */
  get isCalled(): boolean {
    return this.order.isCalled
  }

  /** Nothing of the trolley is in the room, and none is wanted. */
  get isAway(): boolean {
    return this.trolley?.isAway !== false
  }

  update(order: Order) {
    const wasCalled = this.order.isCalled
    this.isPacked = false
    this.order = order
    if (order.isCalled) this.loads = wasCalled ? this.follow(order.loads) : order.loads
    if (this.loads.length > 0 && this.isEmpty) this.startOver()
    this.wake()
  }

  /** The books of "All to …" come back, so the trolley begins with the first load again. */
  private startOver() {
    this.isEmpty = false
    this.done = 0
    this.unseen.clear()
  }

  /**
   * The list changed while the trolley is here. The load on the deck stays, and the books that the library has already still wait for their way.
   */
  private follow(loads: readonly Load[]): readonly Load[] {
    const [here] = this.loads
    // All books have a place in the library, and the room still shows how they go there.
    if (loads.length === 0) return this.loads
    if (!here || !this.isLoaded) return loads
    const own = new Set(idsOf(here))
    const isSame = idsOf(loads[0]).some((itemId) => own.has(itemId))
    return [here, ...(isSame ? loads.slice(1) : loads)]
  }

  /** The engine shows this library next. */
  arrange(view: BookcaseView, crated: ReadonlySet<string>): Porting {
    const held = view.heldItemId ?? null
    const before = this.placed
    this.placed = new Set([...view.shelves, view.cart].flatMap(({ books }) => books.map(({ book }) => book.itemId)).filter((itemId) => itemId !== held))
    this.clearDeck([...before].filter((itemId) => itemId !== held && !this.placed.has(itemId)))
    const waiting = new Set<string>()
    for (const itemId of this.loads.flatMap(idsOf)) {
      if (itemId === held || crated.has(itemId)) this.released.add(itemId)
      else if (!this.placed.has(itemId)) this.released.delete(itemId)
      else if (!this.released.has(itemId)) waiting.add(itemId)
    }
    if (this.loads.length > 0) this.wake()
    return { waiting, unseen: this.unseen }
  }

  /**
   * The books of the last trip go back to the empty deck one by one. With a book of another trip or one behind the trolley, all of them leave the shelves,
   * and the trolley brings them again from the first load on.
   */
  private clearDeck(leaving: readonly string[]) {
    const { trolley, engine: { field } } = this
    if (this.isLoaded || !trolley?.isHere) return
    const own = trolleyRegion(trolley.place, 0)
    const isOwn = (itemId: string) => this.bundleOf(itemId) >= 0
    if (leaving.some(isOwn) && leaving.some((itemId) => !isOwn(itemId) || field.isIn(itemId, own))) field.loadDeck([], 0, TROLLEY.front)
  }

  /** @returns `true` when the trolley isn't in front of this part of the furniture. Otherwise it rolls out, and the caller asks again. */
  makeWay(region: Region): boolean {
    const { trolley } = this
    if (!trolley || trolley.isAway) return true
    const own = trolleyRegion(trolley.place, this.engine.field.deckTop - trolley.place.top)
    const left = trolley.isHere ? own.left : -Infinity
    if (region.left >= own.right || region.right <= left || region.bottom >= own.top) return true
    this.isAsked = true
    this.wake()
    return false
  }

  /** The string around this book is on the deck, and the trolley stands. A tied one opens now. */
  opens(itemId: string): boolean {
    const { trolley } = this
    const bundle = this.bundleOf(itemId)
    if (!trolley?.isHere || bundle < 0) return false
    trolley.untieBundle(bundle)
    return trolley.isOpen(bundle)
  }

  isLoose(itemId: string): boolean {
    return this.trolley?.isOpen(this.bundleOf(itemId)) ?? false
  }

  private bundleOf(itemId: string): number {
    return this.bundles.findIndex((bundle) => bundle.includes(itemId))
  }

  /** The engine calls it in each frame after the motions. */
  step() {
    const { trolley, engine: { field } } = this
    if (!trolley || !this.hasWork) return
    if (trolley.isAway) {
      this.isAsked = false
      if (!this.order.isCalled) this.forget()
      // A change with a book of the deck waits for the trolley. The other ones go first.
      else if (this.engine.isFrontFreeForTrolley && (!this.engine.hasWaitingChange || field.waiting.some((itemId) => this.released.has(itemId)))) this.bring()
      return
    }
    if (!trolley.isHere) return
    if (!this.order.isCalled || this.isAsked) {
      this.sendOut()
      return
    }
    const next = field.waiting.find((itemId) => this.placed.has(itemId) && !this.released.has(itemId))
    if (next !== undefined) {
      if (!this.engine.hasWaitingChange && this.opens(next)) this.release(next)
      return
    }
    if (field.isDeckBusy || this.engine.hasWaitingChange) return
    this.inRow = 0
    // The library refused the place of the last book, and the book came back.
    if (field.waiting.length > 0) {
      this.isLoaded = this.loads.length > 0
      // After "Bring them back", the books are on the deck again.
      if (this.isLoaded) this.label()
    }
    if (!this.isLoaded && this.loads.length > 0) this.sendOut()
    if (!this.isLoaded || field.waiting.length > 0) return
    this.isLoaded = false
    this.done++
    this.loads = this.loads.slice(1)
    if (this.loads.length > 0) this.sendOut()
    else {
      this.isEmpty = true
      this.label()
      this.onChange()
    }
  }

  /** The trolley has something to do, now or when the front is free. */
  get hasWork(): boolean {
    const { trolley, engine: { field }, order } = this
    if (!trolley) return false
    if (trolley.isAway) return order.isCalled || this.loads.length > 0
    if (!trolley.isHere || !order.isCalled || this.isAsked) return true
    if (field.waiting.some((itemId) => this.placed.has(itemId))) return true
    // The hand can hold a book for minutes. The next change of the library wakes the porter then.
    return field.isDeckTouched || (!this.isLoaded && this.loads.length > 0) || (this.isLoaded && field.waiting.length === 0 && !field.isDeckBusy)
  }

  private wake() {
    this.engine.motor.start(this.keepAwake)
  }

  /** While something is in front of the furniture, the porter waits without a frame. The thing goes in a motion, and its last frame calls `step`. */
  private readonly keepAwake = (): boolean => this.hasWork && (this.trolley?.isAway !== true || !this.order.isCalled || this.engine.isFrontFreeForTrolley)

  /** A book on its way from the deck or back to it goes first. */
  private sendOut() {
    if (this.engine.field.isDeckTouched) return
    this.onLeave()
    // The card of an unpacked list falls onto the deck first.
    if (!this.engine.objects.delivery?.isFalling) this.trolley?.rollOut()
  }

  private release(itemId: string) {
    this.engine.field.deckPace = Math.min(MOST_PACE, 1 + this.inRow * FASTER)
    this.inRow++
    this.released.add(itemId)
    this.engine.arrangeAgain()
  }

  private bring() {
    const { trolley } = this
    if (!trolley) return
    // Books that go back to the deck one by one need it empty.
    if (!this.isLoaded && !this.isPacked && !this.engine.field.isDeckAwaited) {
      // After "Bring them back", the books first leave their old places.
      if (idsOf(this.loads[0]).some((itemId) => !this.placed.has(itemId) && !this.released.has(itemId) && this.engine.field.has(itemId))) return
      this.releaseUnseen()
      this.load()
      this.isPacked = true
    }
    if (!trolley.prepare()) return
    this.isPacked = false
    this.engine.field.deckPace = 1
    trolley.rollIn()
  }

  /** While the trolley is out of the view, the rest of a long list goes to the boards that nobody sees. A visible board gets its books one by one. */
  private releaseUnseen() {
    if (this.done < LOADS_IN_VIEW) return
    const goes = ({ itemId }: BookView) => this.placed.has(itemId) && !this.released.has(itemId) && !this.engine.isBoardWanted(itemId)
    const gone = this.loads.flat(2).filter(goes)
    if (gone.length === 0) return
    for (const { itemId } of gone) {
      this.released.add(itemId)
      this.unseen.add(itemId)
    }
    const before = this.loads.length
    this.loads = this.loads.map((load) => load.map((books) => books.filter(({ itemId }) => !this.unseen.has(itemId)))).filter((load) => idsOf(load).length > 0)
    this.done += before - this.loads.length
    this.engine.arrangeAgain()
  }

  /** What is true for the load on the deck, or for the empty deck after the last one. */
  private get words(): TrolleyWords {
    return this.order.wordsOf(this.done + 1, this.done + this.loads.length)
  }

  private label() {
    this.trolley?.relabel(this.words)
  }

  private load() {
    const { trolley, engine: { field } } = this
    if (!trolley) return
    const { place } = trolley
    const [load = []] = this.loads
    const stands = load.map((books, space) => standInSpace(books.map((book) => field.sizeOf(book)), space))
    const books = load.flatMap((bundle, space) => bundle.map((book, index): KeptBook => ({
      place: { placed: { leanDegrees: 0 }, row: '', area: AREAS[0], board: 0, x: 0, book },
      pose: { ...createPose(), x: place.x + (stands[space]?.[index]?.x ?? 0), y: place.top, z: place.spines },
    })))
    trolley.load(this.words, stands)
    trolley.startAway()
    field.loadDeck(books, trolley.shift, TROLLEY.front)
    this.bundles = load.filter((bundle) => bundle.length > 0).map((bundle) => bundle.map(({ itemId }) => itemId))
    this.isLoaded = books.length > 0
    // The empty trolley comes back for "Bring them back".
    this.isEmpty = books.length === 0 && this.done > 0
  }

  /** The trolley left, so the next call begins with the first load again. */
  private forget() {
    this.loads = []
    this.isLoaded = false
    this.done = this.inRow = 0
    this.isEmpty = false
    this.released.clear()
    this.unseen.clear()
    this.engine.field.loadDeck([], 0, TROLLEY.front)
    // Books that still waited for their way have a place in the library.
    this.engine.arrangeAgain()
  }
}
