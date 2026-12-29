import type { BookView } from 'art-library-client'
import { Matrix4, Vector3, type Group, type Ray } from 'three'
import { tokens } from '../../design/design.ts'
import type { HasNewLetter } from '../hasNewLetter.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { spaceOfCounter, type LiftNeeds, type LiftPlace, type LiftRun } from '../objects/liftPlan.ts'
import { playSound } from '../../sound/player.ts'
import type { Materials } from '../materials/materials.ts'
import type { Motor } from '../springs.ts'
import { Actor, AWAY_MM, firstLane, LANE_MM, type Area, type LiftSpace, type Gate, type Place, type Region, type RunningShuffle } from './Actor.ts'
import { ItemInstances } from './ItemInstances.ts'
import { PULLED_IN_MM } from './bookForm.ts'
import { AREAS, Boards, isSamePlace, type Counter } from './Boards.ts'
import type { CoverShelf } from './CoverShelf.ts'
import type { ItemKind, ItemSize } from './itemKind.ts'
import { textsOf } from './textFit.ts'
import { leansBeside, pushNeighbors, type NeighborOf } from './neighbors.ts'
import { shareOver, type Pose } from './pose.ts'
import { belowOf, frontOf, positionOf, spaceOf } from './positions.ts'
import type { Ledge } from '../objects/wheelPlan.ts'
import type { Rack } from './racks.ts'
import { hasGap, moveRow, stayers, type RowBook, type Sides } from './rowSpace.ts'
import { BEFORE_CRATE_MM, FRONT_MM, planShuffle, reachBeside, type Mover } from './shuffle.ts'
import type { SpineAtlas } from './SpineAtlas.ts'

/** The books of the library on their boards. */
export interface Arrangement {
  boards: Record<Area, Place[][]>
  racks: Record<Area, Rack>
  /** The book in the hand of the user. */
  heldId: string | null
  /** The books in the crate, from the oldest to the newest one. A book from the crate stays here while the hand has it. */
  kept: readonly KeptBook[]
  /** When the duster is past a place, in seconds, or `null` for a place that the duster doesn't touch. */
  dustedAt: (x: number, y: number) => number | null
  /** The new books that go to boards out of the view while the trolley is away. They come neither with the lift nor from the front. */
  unseen: ReadonlySet<string>
}

/** A change that can still wait. */
interface Planned extends Pick<Arrangement, 'boards' | 'heldId' | 'kept'> {
  /** The book that the user turned. It can go to another board, and the view follows it. */
  turnedId: string | null
}

const RADIANS = Math.PI / 180
/** The books of the crate fall one after the other. */
const PLUNGE_EVERY_SECONDS = 0.06
/** A book in the crate comes up a little under the pointer or with the focus of the keyboard. */
const HOVERED_MM = 8
/** The last lane. The papers of the reader are in front of it, so no book ever goes further out. */
export const LAST_LANE = 4
/** A falling book leans, so it moves to the left by this way until it is below the boards. */
const DRIFT_MM = 2
/** The hand doesn't push a book into the floor. A book that leans or swings has one of its corners lower than its foot. */
const OVER_FLOOR_MM = 8
/** The hand is this far beside a deep piece of furniture before it goes back in, so it doesn't go to and fro at the edge. */
const LEAVE_MM = 40
/** The duster in front of a book needs this space. */
const BEFORE_BOOK_MM = 45
/** With many new books, only one of them in this time makes a sound. */
const THUD_MS = 320
/** A new book waits this long for the picture of its cover, so it doesn't change on its way. */
const PICTURE_MS = 1200
/** The time between two groups of late covers. */
const COVER_PAINT_MS = 30
/** An item that can't turn starts to the front with this speed, in millimeters for each second. */
const REFUSED_TURN_SPEED = 260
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

/** A book that stays in the crate, with its place there. */
export interface KeptBook {
  place: Place
  pose: Pose
}

/** The bottom of the crate. `Trapdoor` in `objects/trapdoor.ts` moves it in each step of the books, so a book and the boards under it move together. */
export interface Trap {
  /** @param isGap the user opened a gap under all books @returns `false` when the boards are at rest */
  step: (seconds: number, books: readonly BookOnTrap[], isGap: boolean) => boolean
  /** The boards between two places hang down, so a book falls past them. */
  isOpen: (left: number, right: number) => boolean
  /** All boards are at their usual place. */
  isShut: boolean
}

export interface BookOnTrap {
  left: number
  right: number
  /** The way down from the usual place of the boards. */
  depth: number
  /** The book falls, or it starts now. */
  isFalling: boolean
}

/** The lift for single new things, as the field sees it. */
export interface Lift {
  readonly run: LiftRun
  readonly place: LiftPlace
  /** Where a new thing comes up. */
  readonly space: LiftSpace
  /** The part of the front that the open flaps need. */
  readonly region: Region
  /** Something changed that the lift waits for. */
  wake: () => void
}

/** A new book that waits for the lift. */
interface NewBook {
  place: Place
  since: number
}

/** So many new things of another device come up with the lift. More of them come from the front together. */
const MOST_WITH_LIFT = 3
/** The air between the counter and a thing that goes over it to the reader. */
const OVER_COUNTER_MM = 3
/** While nobody sees the room, the texts take their part of a motion of this length, and then the page has a pause. */
const PART_SECONDS = 0.1
/** A title on a cover needs up to 2 ms on a fast computer. */
const TITLES_IN_A_FRAME = 2
/** The page stays alive between two parts of the work behind the shutter. */
const TITLES_IN_A_PART = 12

/**
 * All books of the room and their motions. Only the books near the view have an actor. The books move without React. A
 * book that changes its place goes there, and a scroll or a new size of the window moves no book.
 *
 * `Boards` knows the places, `Actor` moves one book, and `ItemInstances` draws them.
 */
export class ItemField {
  readonly group: Group
  readonly kind: ItemKind
  private readonly motor: Motor
  private readonly atlas: SpineAtlas
  private readonly covers: CoverShelf
  /** The items that the reader saw without their pictures since the room opened. */
  private readonly plain = new Set<string>()
  private coverTimer: ReturnType<typeof setTimeout> | undefined
  private readonly materials: Materials
  private readonly boards: Boards
  private readonly instances: ItemInstances
  private readonly row: number
  /** The motions play this much faster than the hand. */
  pace = 1
  /** The boards of this furniture don't travel. */
  isStill: (area: Area) => boolean = () => true
  /** The other things in front of the shelves are out of the way of a book, or of a group, that goes up to this depth. */
  isWayFree: (depth: number, isGroup: boolean) => boolean = () => true
  /** No door turns now. A door that must open waits for the books of a group, so they don't wait for it. */
  areDoorsStill: () => boolean = () => true
  /** No label is between two boards, where the books come out and go in. */
  areLabelsStill: () => boolean = () => true
  /** The places of the shelf labels in the scrolled boards. */
  private labels: readonly { x: number; y: number }[] = []
  /** A label from the hand waits in front of the shelves. It goes to its board before a group of books starts. */
  isLabelBefore: () => boolean = () => false
  /** The duster is on its hook, or in front of books that go up to this depth. */
  isDusterAway: (depth: number) => boolean = () => true
  /** Called when a book moved, because its shadow moved too. */
  onChange: () => void = () => undefined
  /** The number of the last frame that printed covers, see `printSome`. */
  private printedFrame = -1
  /** Texts of hidden boards are missing. The room calls `paintHidden` for them when nothing moves. */
  onHiddenTexts: () => void = () => undefined
  /** The place of the camera from left to right, for the order of the books in a frame. */
  private middle = 0
  /** Called when a book from the hand is on its board. */
  onLanded: (itemId: string) => void = () => undefined

  private readonly actors = new Map<string, Actor>()
  private readonly moving = new Set<Actor>()
  private hasBooks = false
  /** The room shows the library of the reader, which can be empty. */
  private hasLibrary = false
  /** The frame that answers the reader has no slow work, so the texts of the new boards wait for the next one. */
  private isPaintLater = false
  /** The first texts are there before their books are visible. */
  private isTextMissing = true
  private isInParts = false
  /** The camera waits for the first pictures of the room, so they come in parts, and nothing else prints a cover meanwhile. */
  private comesInParts = false
  private isDisposed = false
  /** Another library came while something covered the room. Its texts can come in parts until the room is visible. */
  private isCovered = false
  private readonly paintedFrames = new Map<unknown, number>()
  /** More books of this library come later, so the texture gets its last size now. */
  private isGrowing = false
  private hoveredId: string | null = null
  /** The first lane that the hand can have where it is. */
  private handLeast = 1
  private focusedId: string | null = null
  private heldId: string | null = null
  private awayId: string | null = null
  /** The other cases of the long series that the reader has. */
  private readonly awayWith = new Set<string>()
  /** The books that change their places together. */
  private shuffle: RunningShuffle | null = null
  private order = 0
  /** The book of the reader. It is in its gap, in front of the shelf, or in front of the reader. */
  private pulled: PulledPlace | null = null
  private dustedAt: Arrangement['dustedAt'] = () => 0
  /** The single new book that comes with a later change of the library. */
  private expected: BookView | null = null
  /** The index card of a new book is still on its way into the drawer. */
  private isBlocked = false
  /** The new book for which each piece of furniture shows a board now. */
  private readonly served = new Map<Area, Actor>()
  /** The new books that wait for the lift, by their IDs. */
  private readonly queue = new Map<string, NewBook>()
  private lastThud = 0
  private hasShownCrate = false
  /** A reader left, so the user sees the crate before the books of the next reader come. */
  private hasLeft = false
  /** The reader is leaving, so a book that still comes into the crate goes down too. */
  private isEmptied = false
  /**
   * The lift takes a new book. The shelves show its place at the end of their travel, so the book goes there in front of the reader.
   */
  onEmerge: (place: Place) => void = () => undefined
  /** The new book from the lift starts its way across the room. */
  onAcross: (place: Place) => void = () => undefined
  /** A card stands in front of the book, so its head can't come out of the row. */
  isBehindCard: (actor: Actor) => boolean = () => false
  /** The lift for single new things, or `null` before the room is there. */
  private counterLift: Lift | null = null
  private wasLiftOpen = false
  /** An index card waits until nothing is in front of the shelves. The new books let it go first. */
  isCardWaiting: () => boolean = () => false
  /** No index card is in the way of the books. A card that is there makes way. */
  isCardAway: () => boolean = () => true
  /** The user moved the board of a book on its way away. Moves it into the view, and returns `false`. */
  onHidden: (place: Place) => boolean = () => true
  /** The next change of the library or the reader waits for the books on their way, so no new book comes out of the drawer. */
  isPaused: () => boolean = () => false
  /** The user wants other boards, but these ones stay for the books that go to them. */
  isHeld: (area: Area) => boolean = () => false
  /** No strip of paper is behind the books in the crate or on its way there. */
  isStripAway: () => boolean = () => true
  /** The strip of paper goes home behind the books in the crate. */
  isStripLeaving: () => boolean = () => false
  /** A book landed in the crate. */
  onGiven: (weight: number) => void = () => undefined
  private kept: readonly KeptBook[] = []
  private unseen: Arrangement['unseen'] = new Set()
  /** The height where a book passes the upper edge of the crate. */
  crateTop = 0
  /** The places of the load on the deck, by the IDs of the books. A book that has no other place goes back there. */
  private readonly deck = new Map<string, Pose>()
  private deckFront = 0
  /** The books from the deck fly this much faster than one alone. */
  deckPace = 1
  /** The trolley isn't in front of this part of the furniture. When it is, it rolls out, and the caller asks again (P-268). */
  isTrolleyAside: (region: Region) => boolean = () => true
  /** The trolley stands at its place, and the string around this book is open. When it is tied, the call opens it. */
  canLeaveDeck: (itemId: string) => boolean = () => true
  /** No string holds this book on the deck. */
  isLoose: (itemId: string) => boolean = () => true
  /** The trolley stands at its place. */
  isTrolleyHere: () => boolean = () => false
  /** The books in the crate still have to go to their new places. */
  private mustShift = false
  /** How far the user pushes or pulls each book in the crate: up is positive. The other ones stand on the bottom. */
  private lifts: ReadonlyMap<string, number> = new Map()
  private isGap = false
  /** The gap that the boards show. It stays while the strip goes home. */
  private isGapShown = false
  trap: Trap | null = null
  /** The boards of the crate moved. */
  onTrap: () => void = () => undefined
  /** The item of the reader waits for air in its stack. */
  private asking: { actor: Actor; frame: number } | null = null
  /** How far the pulled book is out of its gap, from 0 to 1. */
  private openness = 0

  /** @param row the height of a board with its books */
  constructor(kind: ItemKind, materials: Materials, atlas: SpineAtlas, covers: CoverShelf, motor: Motor, row: number, sides: Record<Area, readonly Sides[]>) {
    this.kind = kind
    this.materials = materials
    this.atlas = atlas
    this.covers = covers
    this.motor = motor
    this.row = row
    this.boards = new Boards(row, sides, (item) => kind.edge.sizeOf(item).width)
    this.instances = new ItemInstances(kind, materials, atlas, covers)
    this.group = this.instances.group
    materials.covers.value = covers.texture
    materials.book.uSpace.value = row - tokens['size.plank']
    covers.onReady = () => {
      // Behind the shutter, the pictures are a part of the start of the room. Later they wait for a rest.
      if (motor.isHurried) motor.start(this.paintCovers, true)
      else this.paintAtRest()
    }
  }

  useLift(lift: Lift) {
    this.counterLift = lift
    const { left, right, top, front } = spaceOfCounter(lift.place)
    // While the flaps are open, the counter is as high as they are.
    this.boards.counter = { left, right, front, get top() { return lift.run.isShut ? top : lift.region.top } }
  }

  /** Puts the books on the boards. A book with a new place goes there from its old one. */
  arrange({ boards, racks, heldId, kept, dustedAt, unseen }: Arrangement, density: number) {
    this.unseen = unseen
    this.dustedAt = dustedAt
    this.kept = kept
    // The first thing of an empty library comes from the catalog as each later one. A library that the room didn't show yet has only old things.
    const isFirst = !this.hasBooks && !(this.hasLibrary && (this.expected || this.isFew(boards)))
    this.hasLibrary = true
    const before = this.boards.set(boards, racks)
    this.hasBooks ||= this.boards.size > 0
    const held = this.heldId
    this.heldId = heldId
    this.prepareTexts(density)
    this.requestTexts()
    const { bookcase: { opening: bookcase }, cart: { opening: cart } } = racks
    this.materials.book.uClip.value = [bookcase.bottom, bookcase.top, cart.bottom, cart.top]

    for (const [itemId, book] of this.queue) {
      const place = this.boards.of(itemId)
      if (place) book.place = place
      else this.queue.delete(itemId)
    }
    if (!isFirst) this.takeOut(before)
    const { wanted } = this
    const first: Actor[] = []
    const dropped: Actor[] = []
    const arriving: Actor[] = []
    // The books that go to another board, or past another book, with their old places when these aren't near the view.
    const flying = new Map<Actor, Place | undefined>()
    const sliding = new Map<string, Actor[]>()
    for (const actor of this.actors.values()) {
      const { itemId } = actor.place.book
      const place = this.boards.of(itemId)
      wanted.delete(itemId)
      if (!place) {
        if (itemId === heldId || actor.isGiven) continue
        const gift = kept.find((each) => each.place.book.itemId === itemId)
        // Nobody sees a book on a hidden board, so it comes from above.
        if (gift && (actor.mode !== 'shelf' || this.boards.isInView(actor.place))) {
          if (actor.mode === 'deck') this.takeLane(actor)
          else if (actor.mode === 'shelf') {
            const lane = this.isColumnFree(actor) ? null : this.laneBehindHand(actor)
            if (lane === null) this.takeLane(actor)
            else actor.setLane(lane)
          }
          this.limitTip(actor)
          actor.give(gift.pose, this.crateTop)
          actor.mustSink = this.isEmptied
          actor.isKept = !this.isEmptied
          this.launch(actor)
          continue
        }
        const space = this.deck.get(itemId)
        if (space && (actor.mode !== 'shelf' || this.boards.isInView(actor.place))) {
          if (actor.mode === 'deck' || actor.isGoingToDeck) continue
          if (actor.mode === 'shelf') this.takeLane(actor)
          this.limitTip(actor)
          actor.returnToDeck(space, this.deckFront)
          this.launch(actor)
          continue
        }
        // The library can change again while a book is on its way away.
        if (actor.isGoingAway) continue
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
        const key = this.rowKey(place)
        sliding.set(key, [...(sliding.get(key) ?? []), actor])
      }
    }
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
      } else if (this.boards.isInView(place) && !unseen.has(itemId)) {
        arriving.push(actor)
      }
    }
    if (flying.size > 0) this.shuffleBooks(flying)
    // The other books make room before a book from the hand goes in.
    for (const actor of dropped) {
      // A book that leaves can stand in the gap of this one, so it goes first.
      const isLast = [...this.actors.values()].some((other) => other.isBehind)
      if (actor.mode === 'deck' && !isLast) this.takeLane(actor)
      else actor.setLane(isLast ? LAST_LANE : Math.max(actor.usedLane, this.leastLane(actor), this.shuffle?.lanes ?? 0))
      this.limitTip(actor)
      actor.drop(actor.mode === 'deck' ? this.deckPace : 1)
      actor.isLast = isLast
      this.launch(actor)
    }
    // The library arrived: the books slide in, one board after the other, from the left to the right.
    first.sort((a, b) => a.place.board - b.place.board || a.place.x - b.place.x)
    first.forEach((actor, order) => {
      actor.arrive((order / Math.max(1, first.length)) * (tokens['motion.arrival'] / 1000))
      actor.isSilent = true
      this.launch(actor)
    })
    if (heldId !== null && heldId !== held) this.lift(heldId)
    // The new books are beside each other, so they share a lane. It is behind the hand, which can stay where it is. A hand
    // that takes its book now comes out of the row behind them.
    const lane = Math.max(1, ...arriving.map((actor) => this.nextLane(actor, heldId === held ? this.held : null)))
    for (const actor of arriving) {
      actor.setLane(lane)
      actor.arrive(0, true)
      this.launch(actor)
    }
    this.fillCrate(isFirst)
    this.wakeFlights()
    this.mount()
  }

  /** The books that aren't in the crate anymore, and not in the library, fall. New ones that nobody sees on the shelves come from above. */
  private fillCrate(isFirst: boolean) {
    const { kept } = this
    if (this.isEmptied) return
    const ids = new Set(kept.map(({ place: { book } }) => book.itemId))
    const falling = [...this.actors.values()].filter((actor) => actor.isKept && actor.isGiven && !actor.isPlunging && !ids.has(actor.place.book.itemId)).sort((a, b) => a.pose.x - b.pose.x)
    const [inCrate, onTheirWay] = [falling.filter(({ mode }) => mode === 'crate'), falling.filter(({ mode }) => mode !== 'crate')]
    for (const actor of onTheirWay) actor.mustPlunge = true
    inCrate.forEach((actor, index) => { this.plunge(actor, index * PLUNGE_EVERY_SECONDS) })
    for (const { place, pose } of kept) {
      const old = this.actors.get(place.book.itemId)
      // The book can have a new thickness or a new cover.
      if (old?.isKept && old.isGiven && old.place.book !== place.book) old.place = { ...old.place, book: place.book }
      if (old) continue
      const actor = this.add(place)
      actor.isKept = true
      if (isFirst && !this.hasLeft) actor.stand(pose, this.crateTop)
      else {
        actor.setLane(LAST_LANE)
        actor.comeToCrate(pose, this.crateTop)
        this.launch(actor)
      }
    }
    this.hasShownCrate = true
    this.mustShift = true
    this.requestTexts()
    this.motor.start(this.step)
  }

  /** The books that wait on the trolley. */
  private get onDeck(): Actor[] {
    return [...this.actors.values()].filter(({ mode }) => mode === 'deck')
  }

  /** The upper edge of the highest book on the trolley, or 0 without one. */
  get deckTop(): number {
    return Math.max(0, ...this.onDeck.map(({ front }) => front.top))
  }

  /** The corners of each book on the trolley. */
  get deckCorners(): Vector3[][] {
    return this.onDeck.map((actor) => this.cornersOf(actor))
  }

  /**
   * Puts other books on the trolley. Call it only while nobody sees the trolley.
   *
   * @param shift how far the trolley is from its place
   * @param front the depth of the front of its deck
   */
  loadDeck(books: readonly KeptBook[], shift: number, front: number) {
    for (const actor of this.onDeck) this.remove(actor)
    this.deck.clear()
    this.deckFront = front
    for (const { place, pose } of books) {
      const { itemId } = place.book
      this.deck.set(itemId, pose)
      // A book that has a place already leaves its space on the deck empty.
      if (!this.actors.has(itemId) && !this.boards.of(itemId)) this.add(place).standOnDeck(pose, shift, front)
    }
    this.requestTexts()
    this.mount()
  }

  /** The item is in the room, also while it leaves. */
  has(itemId: string): boolean {
    return this.actors.has(itemId)
  }

  /** The item stands or moves in front of this part of the furniture. */
  isIn(itemId: string, region: Region): boolean {
    const actor = this.actors.get(itemId)
    return actor !== undefined && isMeeting(this.regionOf(actor.pose, actor), region)
  }

  isOnDeck(itemId: string): boolean {
    return this.actors.get(itemId)?.mode === 'deck'
  }

  isBoardInView(place: Pick<Place, 'area' | 'board'>): boolean {
    return this.boards.isInView(place)
  }

  /** The books of the load that stand on the deck now. */
  get waiting(): string[] {
    return this.onDeck.map(({ place: { book } }) => book.itemId)
  }

  /** A book is on its way from the trolley or back to it, or it is in the hand and can still come back. */
  get isDeckBusy(): boolean {
    return [...this.actors.values()].some((actor) => actor.mode !== 'deck' && (actor.isAtDeck || actor.isGoingToDeck || (actor.mode === 'hand' && this.deck.has(actor.place.book.itemId))))
  }

  /** A book is partly over the deck or on its way back to it, so the trolley must stay. A book in its row can wait for a door behind the trolley. */
  get isDeckTouched(): boolean {
    return [...this.actors.values()].some((actor) => actor.mode !== 'deck' && (actor.isAtDeck || (actor.isGoingToDeck && actor.hasLane)))
  }

  /** A book of the library goes back to the trolley, or it waits for its way there. */
  get isDeckAwaited(): boolean {
    return [...this.actors.values()].some((actor) => actor.isGoingToDeck)
  }

  /** No book is in front of this part of the furniture, and the hand is empty. A book that goes back to the trolley waits in its lane or in its row. */
  isFreeForTrolley(path: Region): boolean {
    return [...this.actors.values()].every((actor) => {
      if (actor.mode === 'hand') return false
      if (actor.mode !== 'flight' || actor.isAtCrate) return true
      if (actor.isGoingToDeck) return !actor.hasLane || (actor.isClear && actor.isInLane)
      return !isMeeting(this.wayOf(actor), path)
    })
  }

  /** The trolley with its way to the left is in front of the furniture, or `null` while it is out of the room. */
  setTrolley(counter: Counter | null) {
    this.boards.trolley = counter
    this.tipOutAgain()
  }

  /** The trolley moved with its books. */
  rollDeck(shift: number) {
    const books = this.onDeck
    if (books.length === 0) return
    for (const actor of books) {
      actor.rollTo(shift)
      this.instances.writeMatrices(actor)
    }
    this.uploadMatrices()
  }

  /** The hand, the pointer, and the trapdoor move the books in the crate. @param lifts millimeters from the bottom of the crate */
  liftCrated(lifts: ReadonlyMap<string, number>, isGap: boolean) {
    this.lifts = lifts
    this.isGap = isGap
    this.motor.start(this.step)
  }

  /** The books in the crate go to their places when none of them is on its way in or out. All of them stay where they are while the strip slides down behind them. */
  private shiftCrate() {
    if (this.isStripLeaving()) return
    this.isGapShown = this.isGap
    for (const actor of this.actors.values()) {
      if (actor.mode !== 'crate' || !actor.isKept) continue
      actor.standY.aim(this.lifts.get(actor.place.book.itemId) ?? (this.hoveredId === actor.place.book.itemId || actor.hasFocus ? HOVERED_MM : 0))
      if (!actor.standY.isAtRest) this.moving.add(actor)
    }
    if (!this.mustShift || this.isCrateBusy || this.trap?.isShut === false) return
    this.mustShift = false
    for (const { place: { book }, pose } of this.kept) {
      const actor = this.actors.get(book.itemId)
      if (!actor?.isKept) continue
      actor.shiftInCrate(pose.x)
      if (actor.mode === 'crate' && !actor.standX.isAtRest) this.moving.add(actor)
    }
  }

  private plunge(actor: Actor, delay = 0) {
    actor.plunge(delay)
    playSound(this.kind.sounds.plunge, { weight: actor.weight, delay })
    this.launch(actor)
  }

  private get isCrateBusy(): boolean {
    return [...this.actors.values()].some(({ isBetweenCrated }) => isBetweenCrated)
  }

  /** A book is on its way into the crate or out of it, so no paper can come from behind the books. A book that falls through the floor waits for the paper. */
  get isCrateInUse(): boolean {
    return [...this.actors.values()].some((actor) => !actor.isGoingDown && (actor.isBetweenCrated || actor.isLeavingCrate || (actor.isGiven && actor.mode !== 'crate')))
  }

  /** The user opened a gap, and the books that can fall are at rest in it. */
  get isGapOpen(): boolean {
    const actors = [...this.actors.values()].filter((actor) => actor.mode === 'crate' && actor.isKept)
    return actors.some(({ standY }) => standY.target < 0) && actors.every(({ standY }) => standY.isAtRest)
  }

  /** Nothing moves in the crate, and its bottom is shut. */
  get isCrateAtRest(): boolean {
    return !this.mustShift && !this.isCrateBusy && this.trap?.isShut !== false && [...this.actors.values()].every((actor) => actor.mode !== 'crate' || (actor.standX.isAtRest && actor.standY.isAtRest))
  }

  /** The books in the crate that a hand or an eye finds there. */
  crated(itemId: string): Actor | undefined {
    const actor = this.actors.get(itemId)
    return actor?.isKept && actor.mode === 'crate' ? actor : undefined
  }

  /** The crate must get other books or other places for them. */
  hasOtherCrate(kept: readonly KeptBook[]): boolean {
    return kept.length !== this.kept.length || kept.some(({ place: { book }, pose }, index) => this.kept[index]?.place.book.itemId !== book.itemId || this.kept[index].pose.x !== pose.x)
  }

  /** The books on the trapdoor, and the ones that fall through it. */
  private get onTheTrap(): BookOnTrap[] {
    return [...this.actors.values()].flatMap((actor) => {
      if (!actor.isKept || !(actor.mode === 'crate' || actor.isPlunging)) return []
      const { x } = actor.isPlunging ? actor.cratePose : actor.pose
      return [{ left: actor.isPlunging ? x - DRIFT_MM : x, right: x + actor.size.thickness, depth: Math.max(0, actor.isPlunging ? this.gapOf(actor) : -actor.standY.value), isFalling: actor.isReleased }]
    })
  }

  private gapOf(actor: Actor): number {
    return Math.max(0, -actor.standY.value)
  }

  /**
   * The books can go to these places now. Otherwise, the action waits, and the motions that are on their way end first.
   *
   * No motion that starts can stop forever, because each one waits only for motions that started before it:
   * - A single book comes out of its row at once, or it doesn't start. So no book in front of a gap waits for a book
   *   that is still in its row and that can't come out.
   * - A group of books starts from the boards. No book of an earlier group and no book from the hand is on its way then.
   * - A later single book has a lane in front of the earlier ones, and only the lanes behind it are in its way.
   * - A book from a drawer comes up only when nothing passes there, and nothing new starts until it has its lane.
   * - The doors, the labels, the duster, and the index cards move only when no book is on its way, or they are in front of
   *   all lanes. A card that waits in its drawer isn't in the way of a book.
   * - Doors open for a new shelf only after each book left its drawer, also when the new books themselves come later.
   * - A travel of the boards ends always. A book that must be in the view gets its travel first, and then it starts.
   */
  canArrange({ boards, heldId, turnedId, kept, opensDoors }: Planned & { opensDoors: boolean }): boolean {
    const active = [...this.actors.values()].filter((actor) => actor.mode === 'hand' || actor.mode === 'flight')
    if (!this.hasBooks && this.deck.size === 0) return true
    const isGift = (itemId: string) => kept.some(({ place: { book } }) => book.itemId === itemId)
    const { coming, landings, isMoving, isGroup, hasArrivals, hasReturn, hasLost, hasRemoval } = this.changesTo({ boards, heldId, turnedId, kept })
    if (!isMoving && !opensDoors) return true
    if (!this.isCardAway()) return false
    if (this.pulled || this.awayId !== null || active.some((actor) => actor.isBehind || actor.isOnLift)) return false
    if (hasLost) return false
    if (coming.length > 0 && !this.areLabelsStill()) return false
    // A book that leaves can be in a gap that another one needs, so the other ones land first.
    if (hasRemoval && active.some((actor) => actor.mode === 'flight' && !actor.isLeaving && !actor.isEmerging)) return false
    if (landings.some((place) => !this.isStill(place.area) || !this.boards.isInView(place))) return false
    // The boards travel to the place of a new book, and they would wait for a book that lands now.
    if (landings.some(({ area }) => active.some((actor) => actor.isEmerging && actor.place.area === area && !this.boards.isInView(actor.place)))) return false
    if (isGroup && active.some((actor) => (actor.mode === 'hand' ? !actor.isInLane : actor.isRiding || !actor.isAtCrate))) return false
    // The hand gives way to a group, new books wait in a lane, and a book from the crate is near the hook. The duster is in front of them.
    if (hasArrivals) {
      // The hand can stay in front of a gap, so the new books go behind it, and the group behind them.
      const held = heldId === this.heldId ? this.held : null
      if (held && held.lane < LAST_LANE) {
        held.setLane(LAST_LANE)
        this.wake(held)
      }
      if (held ? !held.isInLane || this.nextLane(null, held) >= LAST_LANE : this.nextLane(null) > LAST_LANE) return false
    }
    if ((hasArrivals || isGroup) && AREAS.some((area) => !this.isStill(area))) return false
    if ((hasArrivals || hasReturn || (isGroup && active.some((actor) => actor.mode === 'hand'))) && !this.isWayFree(FRONT_MM + (LAST_LANE + 1) * LANE_MM, false)) return false
    const taken = heldId === null || heldId === this.heldId ? undefined : this.boards.of(heldId)
    if (taken && (!this.actors.has(taken.book.itemId) || !this.boards.isInView(taken))) return false
    // The same change can take the book out of the hand. Then the hand goes away first.
    const isHandLost = this.held !== null && heldId === null && !isGift(this.held.place.book.itemId) && !this.deck.has(this.held.place.book.itemId) && landings.every(({ book }) => book.itemId !== this.held?.place.book.itemId)
    return coming.every((actor) => {
      if (actor.isKept && actor.mode === 'crate') {
        const lane = this.nextLane(actor)
        return this.isCrateReady(actor) && lane <= LAST_LANE && this.isWayFree(FRONT_MM + (lane + 1) * LANE_MM, false) && this.isColumnFree(actor, isHandLost)
      }
      if (actor.mode === 'deck') {
        const lane = this.nextLane(actor)
        return this.canLeaveDeck(actor.place.book.itemId) && lane <= LAST_LANE && this.isWayFree(FRONT_MM + (lane + 1) * LANE_MM, false) && this.isColumnFree(actor, isHandLost)
      }
      if (actor.mode !== 'shelf' || !this.isStill(actor.place.area)) return false
      // A book that leaves the library goes on to the front.
      const isGoingToCrate = isGift(actor.place.book.itemId)
      const isLeaving = actor.place.book.itemId !== heldId && !isGoingToCrate && !this.deck.has(actor.place.book.itemId)
      const lane = this.nextLane(actor) + (isLeaving || hasArrivals ? 1 : 0)
      if (lane <= LAST_LANE && this.isWayFree(FRONT_MM + (lane + 1) * LANE_MM, false) && this.isColumnFree(actor, isHandLost)) return true
      return isGoingToCrate && this.laneBehindHand(actor) !== null
    })
  }

  /**
   * The lane of a book that goes from its row into the crate behind the book in the hand. The hand moves to the front for that. Without this, the hand
   * can stay in front of the row, and then the book waits forever.
   *
   * @returns `null` when the way isn't free
   */
  private laneBehindHand(actor: Actor): number | null {
    const { held } = this
    if (!held || held === actor) return null
    const lane = this.nextLane(actor, held)
    if (lane >= LAST_LANE) return null
    if (held.lane <= lane) {
      held.setLane(lane + 1)
      this.wake(held)
    }
    return held.isInLane && this.isWayFree(FRONT_MM + (lane + 1) * LANE_MM, false) && this.isColumnFree(actor, true) ? lane : null
  }

  /** The hand can take a book out of the crate. No other book goes in or out, and the bottom is shut. */
  private isCrateReady(actor: Actor): boolean {
    return !this.isCrateBusy && this.trap?.isShut !== false && actor.standX.isAtRest
  }

  /** The places that must be in the view for a change of the library: where the hand takes a book, where one from the hand or from the crate lands, and where a turned one goes. */
  stopsOf({ boards, heldId, turnedId, kept }: Planned): Place[] {
    // The boards stay while the reader takes a book from them.
    if (this.pulled || this.hasNewBook) return []
    const taken = heldId === null || heldId === this.heldId ? undefined : this.boards.of(heldId)
    if (taken && !['hand', 'deck'].includes(this.actors.get(taken.book.itemId)?.mode ?? '')) return [taken, ...this.changesTo({ boards, heldId, turnedId, kept }).landings]
    if (this.heldId === null && turnedId === null && ![...this.actors.values()].some((actor) => actor.isGiven || actor.mode === 'deck' || actor.isGoingToDeck)) return []
    return this.changesTo({ boards, heldId, turnedId, kept }).landings
  }

  /**
   * The books from the crate that stay there until the other landings of the change are over, because the furniture can't show all their places
   * together. Without this, the boards would travel to and fro, and the change would wait forever.
   */
  laterOf(planned: Planned): ReadonlySet<string> {
    const { kept } = planned
    const isBack = ({ isGiven, place: { book } }: Actor) => isGiven && !kept.some(({ place }) => place.book.itemId === book.itemId)
    if (!this.hasBooks || ![...this.actors.values()].some(isBack)) return new Set()
    return new Set(this.changesTo(planned).hidden.filter(({ book: { itemId } }) => this.actors.get(itemId)?.isGiven).map(({ book: { itemId } }) => itemId))
  }

  /** The books in the crate without the ones that leave it now. All of them keep their places. */
  keptWithout(leaving: (itemId: string) => boolean): KeptBook[] {
    return this.kept.filter(({ place: { book } }) => !leaving(book.itemId))
  }

  /**
   * Divides places into the ones that the furniture can show together, and the other ones.
   *
   * @param landings the most important one is the first
   */
  private divide(landings: readonly Place[]): { shown: Place[]; hidden: Place[] } {
    const shown: Place[] = []
    const hidden: Place[] = []
    for (const place of landings) {
      const isNear = shown.every(({ area, board }) => area !== place.area || Math.abs(board - place.board) < this.boards.rowsOf(area))
      ;(isNear ? shown : hidden).push(place)
    }
    return { shown, hidden }
  }

  /** What a change of the library moves: the single books that come to the front, and a group that goes to other boards. */
  private changesTo({ boards, heldId, turnedId, kept }: Planned): { coming: Actor[]; landings: Place[]; hidden: Place[]; isMoving: boolean; isGroup: boolean; hasArrivals: boolean; hasReturn: boolean; hasLost: boolean; hasRemoval: boolean } {
    const places = new Map<string, Place>()
    for (const area of AREAS) for (const row of boards[area]) for (const place of row) places.set(place.book.itemId, place)
    const coming: Actor[] = []
    const gifts = new Set(kept.map(({ place: { book } }) => book.itemId))
    const landings: Place[] = []
    const rows = new Map<string, { from: number; to: number }[]>()
    let isMoving = heldId !== this.heldId
    let isGroup = false
    let hasArrivals = false
    let hasReturn = false
    // A book on its way to its board isn't in the library anymore. It lands first.
    let hasLost = false
    for (const actor of this.actors.values()) {
      const { itemId } = actor.place.book
      const place = places.get(itemId)
      const isTaken = itemId === heldId && itemId !== this.heldId
      if (isTaken || (!place && actor.mode === 'shelf' && itemId !== heldId)) {
        coming.push(actor)
        continue
      }
      if (actor.mode === 'deck') {
        if (!place && !gifts.has(itemId)) continue
        coming.push(actor)
        if (place) landings.push(place)
        continue
      }
      if (!place) {
        isMoving ||= actor.mode === 'hand' && itemId !== heldId
        if (actor.mode === 'flight' && !actor.isLeaving && itemId !== heldId) {
          isMoving = true
          hasLost ||= !actor.isEmerging || actor.isGoingIn || actor.isRiding
        }
        continue
      }
      if (actor.isGoingToDeck) {
        landings.push(place)
        isMoving = true
        continue
      }
      if (actor.isGiven) {
        landings.push(place)
        isMoving = true
        // It goes back like the books of a group, in front of the crate.
        hasReturn ||= actor.isAtCrate
        isGroup ||= hasReturn
        continue
      }
      if (actor.mode === 'hand') {
        if (itemId !== heldId) landings.push(place)
        continue
      }
      if (!isSamePlace(actor.place, place)) isMoving = true
      if (itemId === turnedId && actor.mode === 'shelf' && this.rowKey(actor.place) !== this.rowKey(place)) landings.push(place)
      if (this.rowKey(actor.place) !== this.rowKey(place) || positionOf(actor.place) !== positionOf(place)) isGroup = true
      else if (actor.mode === 'shelf') {
        const key = this.rowKey(place)
        rows.set(key, [...(rows.get(key) ?? []), { from: actor.x.value + orderIn(actor.level.value), to: place.x + orderIn(belowOf(place)) }])
      } else if (!isSamePlace(actor.place, place) || actor.place.placed.leanDegrees !== place.placed.leanDegrees) {
        // A book that leans at once in its gap would go through the book beside it, which is still on its way to the side.
        isGroup = true
      }
    }
    for (const row of rows.values()) isGroup ||= stayers(row.sort((a, b) => a.to - b.to).map(({ from }) => from)).size < row.length
    for (const [place, source] of this.sourcesOf(places.values(), (itemId) => this.boards.of(itemId) !== undefined)) if (!source && this.boards.isInView(place)) isGroup = hasArrivals = true
    for (const [itemId, place] of places) {
      if (this.queue.has(itemId)) continue
      const old = this.actors.has(itemId) ? undefined : this.boards.of(itemId)
      if (old && !isSamePlace(old, place) && this.boards.isInView(place)) isGroup = true
    }
    // The hand takes a book only in the view, and a book from the hand lands only there. So these places are the first ones.
    const taken = heldId === null || heldId === this.heldId ? undefined : this.boards.of(heldId)
    const isFromHand = ({ book: { itemId } }: Place) => this.actors.get(itemId)?.mode === 'hand'
    const { shown, hidden } = this.divide([...(taken ? [taken] : []), ...landings.filter(isFromHand), ...landings.filter((place) => !isFromHand(place))])
    return { coming, landings: shown.filter((place) => place !== taken), hidden, isMoving: isMoving || isGroup || coming.length > 0, isGroup, hasArrivals, hasReturn, hasLost, hasRemoval: coming.some(({ mode, place: { book } }) => mode !== 'deck' && book.itemId !== heldId && !gifts.has(book.itemId) && !this.deck.has(book.itemId)) }
  }

  /** No other book is in front of this one now or later on its way. */
  private isColumnFree(actor: Actor, isHandLost = false): boolean {
    // A book that leaves turns to the reader in front of the lanes.
    const region = (actor.isOnLift ? actor.liftRegion : null) ?? (actor.isGoingAway ? this.wayOf(actor) : this.regionOf(actor.pose, actor))
    if (!actor.isOnLift && !this.isLiftClear(region)) return false
    if (actor.mode === 'shelf' && !this.isTrolleyAside(region)) return false
    return [...this.actors.values()].every((other) => {
      if (other === actor || (other.mode !== 'hand' && other.mode !== 'flight') || other.isBehindLanes || other.isInside || (other.isBehind && !other.hasLane)) return true
      // A group that didn't start yet lets the book pass.
      if (other.isRiding && this.shuffle?.time === 0) return true
      if (other.isLast && other.isInLane) return true
      // The hand gives way to a book from the lift.
      if ((isHandLost || actor.isOnLift) && other === this.held) return true
      return !isMeeting(region, this.wayOf(other))
    })
  }

  /** The part of the front that a book needs until the end of its way. */
  private wayOf(actor: Actor): Region {
    if (actor.mode === 'flight' && !actor.isLeaving) actor.goalAt()
    return (actor.isOnLift ? actor.liftRegion : null) ?? this.regionOf(actor.pose, actor, actor.mode === 'hand' ? actor.pose : actor.end)
  }

  /** A book that goes away comes out of its row and takes its lane. */
  private leaveRow(actor: Actor): boolean {
    this.easeHand()
    const depth = FRONT_MM + (this.nextLane(actor) + 1) * LANE_MM
    // A book that doesn't go to a drawer goes one more lane to the front.
    const last = LAST_LANE - ([...this.actors.values()].some(({ isLast }) => isLast) ? 1 : 0)
    if (!this.areLabelsStill() || !this.isColumnFree(actor) || this.nextLane(actor) >= last || !this.isWayFree(depth, false)) return false
    this.takeLane(actor)
    return true
  }

  /** The hand goes back to the first lane that is free after the books behind it landed. Without this, its lane only gets higher, and then there is no lane in front of it. */
  easeHand() {
    const { held } = this
    if (!held || [...this.actors.values()].some((actor) => actor !== held && actor.mode === 'flight' && !(actor.isBehind && !actor.hasLane))) return
    const lane = this.nextLane(held)
    if (lane >= held.lane) return
    held.setLane(lane)
    this.wake(held)
  }

  /** There is a lane for new books behind the hand. The hand moves to the front for that. */
  private isHandInFront(actor: Actor, held: Actor | null): boolean {
    const lane = this.nextLane(actor, held)
    if (held && held.lane <= lane && lane < LAST_LANE) {
      held.setLane(lane + 1)
      this.wake(held)
    }
    return lane <= LAST_LANE && (!held || (held.lane > lane && held.isInLane))
  }

  /** A book over the platform takes its lane. The book in the hand is in front of it, because the hand can go anywhere. */
  private leaveLift(actor: Actor): boolean {
    if (!this.isPlaceReady(actor)) return false
    const lane = this.nextLane(actor, this.held)
    if (!this.isHandInFront(actor, this.held) || !this.isColumnFree(actor) || !this.isWayFree(FRONT_MM + (lane + 1) * LANE_MM, false)) return false
    actor.setLane(lane)
    return true
  }

  /**
   * No book is right in front of the shelves, and none comes out or goes in. The doors can turn then.
   *
   * @param isOpening a group of books that didn't start yet waits for doors that open, and doors that close wait for the group
   */
  isFrontFree(isOpening: boolean): boolean {
    if (this.pulled || this.awayId !== null || this.counterLift?.run.isShut === false) return false
    const isGroupReady = isOpening && this.shuffle?.time === 0
    return [...this.actors.values()].every((actor) => actor.mode === 'shelf' || actor.mode === 'deck' || (actor.isAtCrate && !actor.isRiding) || (isGroupReady && actor.isRiding) || (isOpening && actor.isBehind && !actor.hasLane) || (isAlone(actor) && !actor.isShortOfLane && !actor.isGoingIn && !actor.isOnLift))
  }

  /** No book is in front of the shelves, and none is on its way. */
  get isFrontEmpty(): boolean {
    return [...this.actors.values()].every(({ mode, isGoingDown }) => mode === 'shelf' || mode === 'crate' || mode === 'deck' || isGoingDown)
  }

  /** A book goes through the front edge of its row now, or it started and can't wait anymore. */
  get isRowCrossed(): boolean {
    return [...this.actors.values()].some((actor) => actor.isGoingIn || (actor.isRiding && this.shuffle?.time !== 0) || (actor.isBehind && (actor.mode === 'hand' || actor.hasLane)))
  }

  /** New books wait in a drawer. */
  get hasQueue(): boolean {
    return this.queue.size > 0
  }

  /** A book of a reader who left is still in the crate. */
  get hasGiven(): boolean {
    return [...this.actors.values()].some(({ isGiven, isKept }) => isGiven && !isKept)
  }

  /** Books or the hand are in this part of the room, or they come there. @param isHandAnywhere a book in the hand can come there at any time */
  isInUse(part: Region, isHandAnywhere = true): boolean {
    // The books behind the duster stay in front of their places until it is home.
    const isBehind = this.isBehindDuster
    return [...this.actors.values()].some((actor) => {
      if ((actor.mode !== 'hand' && actor.mode !== 'flight') || actor.isBehindLanes) return false
      // The hand can go anywhere before the duster is past it.
      if (actor.mode === 'hand') return isHandAnywhere || isMeeting(this.regionOf(actor.pose, actor), part)
      const region = this.regionOf(actor.pose, actor, isBehind && actor.isRiding ? actor.pose : actor.end)
      return isMeeting(region, part)
    })
  }

  /** A book goes over the edge of the crate in this part of the room, into the crate or out of it. */
  isOverRim(part: Region): boolean {
    return [...this.actors.values()].some((actor) => (actor.isBetweenCrated || actor.isLeavingCrate) && isMeeting(this.regionOf(actor.pose, actor), part))
  }

  /** Another library comes, and nobody sees the room. @param isGrowing its books come in more than one part */
  changeLibrary(isGrowing: boolean) {
    for (const actor of [...this.actors.values()]) this.remove(actor)
    this.forget()
    this.atlas.forget()
    this.isCovered = true
    this.isGrowing = isGrowing
  }

  /** All books are out of the view, and they belong to a reader who left. */
  forget() {
    // A book that goes down in the crate goes on, and it leaves by itself.
    for (const actor of [...this.actors.values()]) if (!actor.isGiven) this.remove(actor)
    this.boards.set({ bookcase: [], cart: [] }, this.boards.racks)
    this.hasBooks = this.hasLibrary = false
    this.heldId = this.awayId = this.hoveredId = this.focusedId = null
    this.kept = []
    this.deck.clear()
    this.isEmptied = false
    this.plain.clear()
    this.shuffle = null
    this.queue.clear()
    this.counterLift?.wake()
    this.expected = null
    this.mount()
    this.motor.start(this.step)
  }

  /** A book is in the hand, in front of the reader, or on its way to a board. */
  get isInMotion(): boolean {
    return this.pulled !== null || this.awayId !== null || this.hasNewBook || [...this.actors.values()].some(({ mode, isGiven }) => mode === 'hand' || (mode === 'flight' && !isGiven))
  }

  /** The book of an index card comes up with the lift, also in an empty library and beside other new ones. */
  expectBook(expected: BookView | null) {
    this.expected = expected
  }

  /** While something else moves in the drawer, the new book waits. */
  block(isBlocked: boolean) {
    this.isBlocked = isBlocked
  }

  /** A new book is on its way from the lift. The boards go to its place first, and then to the one of the next action. */
  get hasNewBook(): boolean {
    return [...this.moving].some((actor) => actor.isEmerging)
  }

  /** The corners of each book on its way between the lift and a board. */
  get carried(): Vector3[][] {
    return [...this.moving].filter((actor) => actor.isCarried).map((actor) => this.cornersOf(actor))
  }

  /** The corners of each book in the crate. */
  get inCrate(): Vector3[][] {
    return [...this.actors.values()].filter(({ mode, isGoingDown }) => mode === 'crate' || isGoingDown).map((actor) => this.cornersOf(actor))
  }

  private cornersOf(actor: Actor): Vector3[] {
    const { matrix, size: [thickness, height, width] } = this.instances.drawnOf(actor)
    const transform = new Matrix4().fromArray(matrix)
    return [0, thickness].flatMap((x) => [0, height].flatMap((y) => [-width, 0].map((z) => new Vector3(x, y, z).applyMatrix4(transform))))
  }

  /** The place for a paper behind the books of the crate: the middle of one book, or `null` when it isn't there, and the depth of the last back, or `null` for an empty crate. */
  behindCrated(itemId: string | null): { middle: number | null; back: number | null } {
    const book = itemId === null ? undefined : this.actors.get(itemId)
    const backs = [...this.actors.values()].filter(({ isKept, mode, isGoingDown }) => (isKept && mode === 'crate') || isGoingDown).map(({ cratePose, width }) => cratePose.z - width)
    return { middle: book?.isKept ? book.cratePose.x + book.size.thickness / 2 : null, back: backs.length > 0 ? Math.min(0, ...backs) : null }
  }

  /** The books near the view that don't wait for the lift. */
  private get wanted(): Map<string, Place> {
    const wanted = this.boards.nearView()
    for (const itemId of this.queue.keys()) wanted.delete(itemId)
    return wanted
  }

  /** The book from the index card. It has no ID of an item yet, but each edition has its own look. */
  private isExpected(book: BookView): boolean {
    return this.expected?.title === book.title && this.expected.variation === book.variation
  }

  /** The whole library has so few things that they come up with the lift. */
  private isFew(boards: Arrangement['boards']): boolean {
    const owners = new Set(AREAS.flatMap((area) => boards[area].flat().map(({ book }) => book.ownerId)))
    return !this.isGrowing && owners.size > 0 && owners.size <= MOST_WITH_LIFT
  }

  /** @returns the things that weren't in the library before. `true`: it comes up with the lift, and not from the front. */
  private sourcesOf(places: Iterable<Place>, wasThere: (itemId: string) => boolean): Map<Place, boolean> {
    const added = [...places].filter(({ book: { itemId } }) => !wasThere(itemId) && !this.unseen.has(itemId) && !this.actors.has(itemId) && !this.queue.has(itemId))
    // The cases of one series are one thing.
    const others = new Set(added.filter(({ book }) => !this.isExpected(book)).map(({ book }) => book.ownerId))
    // The library of a friend comes in parts, and its last part can be small.
    const isFew = this.hasBooks && !this.isGrowing && others.size <= MOST_WITH_LIFT
    return new Map(added.map((place) => [place, this.counterLift !== null && (isFew || this.isExpected(place.book))]))
  }

  private takeOut(before: ReadonlyMap<string, Place>) {
    const sources = this.sourcesOf(this.boards.all, (itemId) => before.has(itemId))
    // A long series has two cases, and both come up.
    if ([...sources.keys()].some(({ book }) => this.isExpected(book))) this.expected = null
    for (const [place, isFromLift] of sources) {
      if (!isFromLift) continue
      this.queue.set(place.book.itemId, { place, since: performance.now() })
      this.covers.request(place.book, true)
    }
    if (this.queue.size === 0) return
    this.motor.start(this.step)
  }

  /** The lift takes the next new book when no other book is on it. */
  private release() {
    const { counterLift: lift } = this
    if (!lift) return
    const now = performance.now()
    let hasChanged = false
    while (this.queue.size > 0 && !this.pulled && this.awayId === null && !this.isPaused()) {
      // The books for the visible boards are next, so the shelves travel less.
      const waiting = [...this.queue.values()]
      const next = waiting.find(({ place }) => this.boards.isInView(place)) ?? waiting[0]
      if (!next || this.isBlocked || !lift.run.isFree || this.isCardWaiting() || !this.isCardAway()) break
      const { place, since } = next
      const { book } = place
      // Books that wait for a free way across the shelves go before the next new one.
      if (!prefersReducedMotion() && (this.shuffle?.time === 0 || !this.isWayFree(0, false) || [...this.actors.values()].some((actor) => actor.isOnLift))) break
      // The boards show the place of each book, so a book for another board waits until the ones before it go to theirs.
      if ([...this.actors.values()].some((actor) => actor.isEmerging && !actor.isGoingAcross) && !this.boards.isInView(place)) break
      if (this.covers.isLoading(book) && now - since < PICTURE_MS) break
      this.covers.paintNow(book)
      this.covers.drawTitle(book)
      this.onEmerge(place)
      this.queue.delete(book.itemId)
      hasChanged = true
      const actor = this.add(place)
      lift.run.take(book.itemId)
      this.limitTip(actor)
      actor.emerge(lift.space)
      this.launch(actor)
    }
    if (hasChanged) this.mount()
  }

  /**
   * A shelf that gets an old label goes before a new thing under the shut flaps. The thing waits in the queue again, and the lift takes it after the change.
   * Without this, the change waits for the lift, and the thing comes up through a label that waits for its new shelf.
   */
  clearLift() {
    const { run } = this.counterLift ?? {}
    if (!run?.isShut || run.load === null) return
    const actor = this.actors.get(run.load)
    if (!actor?.isOnLift) return
    const { place } = actor
    run.leave(place.book.itemId)
    this.remove(actor)
    this.queue.set(place.book.itemId, { place, since: performance.now() })
    this.mount()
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
    // The hand has the book, or it takes the book from its row now.
    if (itemId === this.heldId) return 'stay'
    // The way from the lift goes to the place that the book has when it is in front of the shelves.
    if (actor.isEmerging && actor.isOnLift) return 'stay'
    // A book from the crate goes back like one from the hand.
    if (wasHeld || actor.mode === 'hand' || actor.mode === 'deck' || actor.isGoingToDeck || actor.isGiven) {
      return actor.isAtCrate ? 'fly' : 'drop'
    }
    if (actor.isAway) {
      actor.settle()
      return 'stay'
    }
    if (actor.mode === 'flight') {
      if (actor.isDropping && !actor.isRiding && actor.lane < this.leastLane(actor)) actor.passFurther(this.nextLane(actor))
      return 'stay'
    }
    // It turns in front of the shelf, so it goes there like a book that changes its board. A book that leaves its stack does it too: on its way to the side,
    // it would sink into the books that stay.
    return this.rowKey(old) === this.rowKey(place) && positionOf(old) === positionOf(place) && !this.isLeavingStack(old, place) ? 'slide' : 'fly'
  }

  /** Other items of the stack stay in it, and this one gets a place outside. */
  private isLeavingStack({ book: { itemId }, stack }: Place, place: Place): boolean {
    if (!stack || stack.id === place.stack?.id) return false
    return [...this.actors.keys()].some((other) => other !== itemId && this.boards.of(other)?.stack?.id === stack.id)
  }

  /** The board and the bay of a place. No book can slide through the upright between two bays. */
  private rowKey({ area, board, x }: Place): string {
    return `${area} ${String(board)} ${String(this.boards.sides[area].findIndex(({ right }) => x < right))}`
  }

  /** The books of a board that keep their order slide along it. The other ones must pass in front of them. */
  private slide(row: Actor[], flying: Map<Actor, Place | undefined>) {
    if (row.every((actor) => actor.x.target === actor.place.x) && !row.some(({ position }) => position === 'lying')) return
    if (row.some(({ place }) => !this.boards.isInView(place))) {
      for (const actor of row) {
        actor.settle()
        this.wake(actor)
      }
      return
    }
    row.sort((a, b) => a.place.x - b.place.x || belowOf(a.place) - belowOf(b.place))
    const staying = stayers(row.map((actor) => actor.x.value + orderIn(actor.level.value)))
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

  /** Plans the ways of all books that go to other places now. */
  private shuffleBooks(flying: Map<Actor, Place | undefined>) {
    const { row } = this
    const riders: { actor: Actor; area: Area; mover: Mover; isDeparting: boolean; isHidden: boolean }[] = []
    for (const [actor, old] of flying) {
      const { place } = actor
      const to = { ...actor.goalAt() }
      const from = actor.isAtCrate ? actor.liftPose : { ...actor.pose }
      const isDeparting = !this.boards.isInView(place)
      // A book goes to a hidden board behind the edge of the furniture where it is now.
      const area = isDeparting && this.sideOf(from.x) === 'cart' ? 'cart' : isDeparting ? 'bookcase' : place.area
      // A book comes from a hidden board, or goes to one, straight up or down behind the edge of the opening.
      const origin = this.sideOf(from.x) === 'cart' ? 'cart' : 'bookcase'
      const hidden = old ?? (actor.isAtCrate || this.isShown(origin, from.y, row - tokens['size.plank']) ? null : { board: this.boards.boardAt(area, from) })
      if (isDeparting && hidden) {
        actor.settle()
        this.wake(actor)
        continue
      }
      const rows = this.boards.rowsOf(area) + 1
      if (hidden) Object.assign(from, to, { y: to.y + (hidden.board < place.board ? rows : -rows) * row })
      if (isDeparting) Object.assign(to, from, { y: from.y + (this.boards.boardAt(area, from) > place.board ? rows : -rows) * row, tip: 0, yaw: 0 })
      // It goes over its groove, and then down into it.
      to.y += actor.rules.lift
      const { thickness, height, depth: width } = actor.size
      const lift = actor.mode === 'shelf' && !hidden ? actor.outLift : 0
      riders.push({ actor, area, isDeparting, isHidden: hidden !== null, mover: { from, to, thickness, height, width, lift } })
      if (hidden) Object.assign(actor.pose, from)
    }
    if (riders.length === 0) return
    // Between the bookcase and the cart, the books pass in front of the crate.
    const isAcross = riders.some(({ mover: { from, to } }) => this.sideOf(from.x) !== this.sideOf(to.x) || this.sideOf(from.x) === 'aisle')
    const plan = planShuffle(riders.map(({ mover }) => mover), (mover) => this.dustedAt(mover.from.x + mover.thickness, mover.from.y), Math.max(isAcross ? BEFORE_CRATE_MM : FRONT_MM, ...riders.map(({ actor, isHidden, isDeparting, mover: { from, to } }) => this.clearBetween(actor, from, to, !isHidden && !isDeparting))))
    const lanes = Math.ceil(plan.depth / LANE_MM)
    const shuffle: RunningShuffle = { ...plan, lanes, time: 0, order: ++this.order }
    this.shuffle = shuffle
    this.tipOutAgain()
    riders.forEach(({ actor, area, mover, isDeparting, isHidden }, index) => {
      const track = plan.tracks[index]
      if (!track) return
      // Nobody sees how a book leaves a hidden board, and a travel can bring another board there.
      if (isHidden) mover.from.z = actor.pose.z = track.lane
      // At the end, it waits for its gap in the last lane of the group at most.
      actor.lane = lanes - 1
      actor.join({ shuffle, track, from: mover.from, to: mover.to, isDeparting, isFromCrate: actor.isAtCrate })
      actor.cutArea = area
      const isFar = !actor.isBackFromCrate && Math.abs(mover.from.y - mover.to.y) > row * this.boards.rowsOf(actor.place.area)
      actor.isCut = isDeparting || isFar || !this.isInside(actor)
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

  /** The books of a group come out behind the duster, and they wait until it is home. */
  get isBehindDuster(): boolean {
    const { shuffle } = this
    return shuffle !== null && shuffle.time > 0 && shuffle.time < shuffle.gateAt && !this.isDusterAway(depthOf(shuffle))
  }

  /** The depth in front of all books that are on their way, or 0. The ones that come out behind the duster don't count. */
  get front(): number {
    const isBehind = this.isBehindDuster
    const depths = [...this.actors.values()]
      .filter((actor) => actor.mode === 'hand' || (actor.mode === 'flight' && !(isBehind && actor.isRiding)))
      .map((actor) => Math.max(actor.pose.z, actor.isRiding ? actor.rideZ : actor.isAtCrate || actor.isGoingIn ? 0 : actor.laneZ + (actor.isGoingAway ? AWAY_MM : 0)) + BEFORE_BOOK_MM)
    return Math.max(0, ...depths)
  }

  /** The whole book is in the opening, now and at the end of its way. One that comes from the crate starts below the opening, and there the furniture isn't in front of it. */
  private isInside(actor: Actor): boolean {
    const { top, bottom } = this.boards.racks[actor.place.area].opening
    return (actor.isBackFromCrate ? [actor.end] : [actor.pose, actor.end]).every(({ y }) => y > bottom - 1 && y + actor.size.height < top + 1)
  }

  /** The place of the book is in the view, and the book can go there. */
  private isShownWhole(actor: Actor): boolean {
    const { place: { area, board }, size: { height } } = actor
    const floor = this.floorOf(actor.place)
    return actor.isCut || this.boards.racks[area].showsWhole(board, this.boards.positionOf(area), floor, floor + height)
  }

  /**
   * The board of the book is in the view and at rest. A new thing waits for it on the platform of the lift, and then it goes to its place in one way.
   * The furniture starts to move there when the lift takes the thing, see `onEmerge`.
   *
   * The furniture shows the place of one new book until this book goes across. Otherwise two books for different boards would move it to and fro without an end.
   * A book in front of the furniture is served before one on the platform, because it can stand in the way of that one.
   */
  private isPlaceReady(actor: Actor): boolean {
    const { area } = actor.place
    if (!this.isStill(area) && !this.isHeld(area)) return false
    const served = this.served.get(area)
    const isFree = !served || served === actor || this.actors.get(served.place.book.itemId) !== served || !served.isEmerging || served.isGoingAcross || (served.isOnLift && !actor.isOnLift)
    if (isFree) this.served.set(area, actor)
    return this.isShownWhole(actor) || (isFree && this.onHidden(actor.place))
  }

  /** Books come out of the boards of this furniture or go to them. The boards wait for them. */
  isAwaited(area: Area): boolean {
    if (this.pulled?.inRow && this.awayId !== null && this.boards.of(this.awayId)?.area === area) return true
    return [...this.moving].some((actor) => {
      // A new book on the platform waits for the boards, so they can't wait for it.
      if (actor.isBehind && !actor.isOnLift) return this.standOf(actor).area === area
      // A book from the lift waits for the boards, until it goes to one of them.
      if (actor.mode !== 'flight' || actor.isLeaving || (actor.isEmerging && !actor.isGoingAcross)) return false
      return actor.place.area === area || (actor.isRiding && (actor.cutArea === area || (!actor.isClear && this.standOf(actor).area === area)))
    })
  }

  /** A new book is on its way to these boards. */
  hasNewFor(area: Area): boolean {
    return [...this.moving].some((actor) => actor.isEmerging && actor.place.area === area)
  }

  /** A part of a book at this height is visible. */
  private isShown(area: Area, y: number, height: number): boolean {
    const { top, bottom } = this.boards.racks[area].opening
    return y < top - 1 && y + height > bottom + 1
  }

  private add(place: Place): Actor {
    const actor = new Actor(this.kind, place, this.boards, this.row - tokens['size.plank'])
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
    const isNew = this.atlas.prepare(density, this.row - tokens['size.plank'], this.isGrowing ? Math.max(this.boards.capacity, this.boards.fullest) : this.boards.fullest)
    const { book } = this.materials
    book.uAtlas.value = this.atlas.texture
    book.uAtlasTexel.value = [1 / this.atlas.size.width, 1 / this.atlas.size.height]
    if (isNew) this.isTextMissing = true
  }

  /**
   * @param stop the first board at the end of the travel, or `null` while it isn't known
   * @param isHeld a finger holds the shelves, also between two stops
   */
  scroll(area: Area, position: number, stop: number | null, isHeld = false) {
    const { hasMoved, hasNewRange, hasNewStop } = this.boards.scroll(area, position, stop, isHeld)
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
      const board = actor.isBehind ? this.standOf(actor) : actor.place
      if (board.area !== area) continue
      actor.travelWith(this.boards.shiftOf(board))
      // The furniture cuts a book that leaves the opening with its board.
      if ((actor.isRiding || actor.isGoingIn) && !actor.isCut && !this.isInside(actor)) {
        actor.isCut = true
        this.instances.writeTraits(actor)
        hasNewTraits = true
      }
      if (actor.mode === 'shelf') actor.settleHeight()
      else if (actor.mode === 'crate') continue
      this.instances.writeMatrices(actor)
    }
    if (hasNewTraits) this.instances.uploadTraits()
    this.notePlainBooks()
    this.printMoving()
    // The boards that come next get some titles in each frame, so no frame has all titles of a board.
    this.printSome()
    this.uploadMatrices()
  }

  /** The camera has another place, so other books are in the middle of the view. See `ItemInstances.fill`. */
  look(middle: number) {
    if (middle === this.middle) return
    this.middle = middle
    this.layRibbons()
    this.instances.fill(this.actors.values(), middle)
  }

  private isBusy(actor: Actor): boolean {
    return actor.mode !== 'shelf' || actor.isAway || actor.hasFocus
  }

  /** Fills the instances again with the books near the view. */
  private mount() {
    this.covers.nextSet()
    // The shutter waits for the pictures of the visible boards, so they load before the others.
    for (const { place } of this.actors.values()) if (this.boards.isInView(place)) this.covers.request(place.book, false, positionOf(place) === 'face-out')
    for (const actor of this.actors.values()) {
      const { book } = actor.place
      this.covers.request(book, false, actor.position === 'face-out')
      // A book that comes into the view with a known cover or text has it at once.
      this.dress(actor)
      if (actor.text.isAtRest) actor.text.jump(this.atlas.find(actor.printed)?.isPainted ? 1 : 0)
      actor.isAway = book.itemId === this.awayId || this.awayWith.has(book.itemId)
      actor.hasFocus = book.itemId === this.focusedId
    }
    this.notePlainBooks()
    this.printMoving()
    this.layRibbons()
    this.instances.fill(this.actors.values(), this.middle)
    this.relax()
    if (this.moving.size + this.queue.size > 0) this.motor.start(this.step)
    this.onChange()
  }

  /** Only the books at the end of the travel get new texts. The other ones pass too fast to read. */
  private requestTexts() {
    const { visible, hidden } = this.boards.nearStop()
    if (this.hasShownCrate) visible.push(...[...this.actors.values()].filter(({ isKept }) => isKept).map(({ place }) => place.book))
    // The book in the hand is on no board while it isn't over a free place, and the reader sees its spine all the time.
    const passing: BookView[] = []
    for (const { mode, printed, place: { book } } of this.actors.values()) {
      if (mode === 'hand' || mode === 'deck') visible.push(book)
      else if (mode === 'flight') passing.push(book)
      if (printed !== book) passing.push(printed)
    }
    if (visible.length + hidden.length === 0) return
    this.atlas.request(visible, hidden, passing)
    const isFirst = this.isTextMissing
    this.isTextMissing = false
    if (this.comesInParts) void this.paintInParts(({ place, mode, isAway }) => mode !== 'shelf' || isAway || this.boards.isInView(place))
    else if (isFirst && !this.motor.isHurried) this.atlas.paint(Infinity)
    else if (isFirst && !this.isCovered) void this.paintInParts()
    if (this.atlas.hasUrgentWork && !this.isInParts) {
      this.isPaintLater = true
      this.motor.start(this.paint)
    }
    this.showTexts()
    // Without a visible text, no frame follows that could start the work at rest.
    if (this.atlas.hasWork) this.onHiddenTexts()
  }

  /** The next library comes before the camera goes to this room. The way waits for `isWithoutTexts`. */
  comeInParts() {
    this.comesInParts = true
  }

  /** All pictures are there, and the camera starts. */
  endParts() {
    this.comesInParts = false
    this.printMoving()
  }

  /**
   * Nobody sees the room yet, so the first texts come in parts, and the page stays alive between them. The shutter or the camera waits for the last one.
   *
   * @param needsPrint the items that need their print now
   */
  private async paintInParts(needsPrint: (actor: Actor) => boolean = () => true) {
    if (this.isInParts) return
    this.isInParts = true
    if (this.comesInParts) {
      // The library comes in the task that changes the room. The next frame has the new elements of the page, and the texts start after it.
      await nextFrame()
      await nextTask()
    }
    while (!this.isDisposed && this.paintPart(needsPrint)) {
      // The camera waits, and two parts stay below the budget of a frame.
      if (this.comesInParts && this.paintPart(needsPrint)) await nextFrame()
      else await nextTask()
    }
    if (this.isDisposed) return
    // Nobody saw the items without their texts, so no text comes in slowly.
    this.showTexts()
    this.isInParts = false
    this.motor.redraw()
  }

  /**
   * One part of the first texts and covers. The texts come first, because a change of the stop can ask for more of them meanwhile.
   *
   * @returns `false` when all of them are there
   */
  private paintPart(needsPrint: (actor: Actor) => boolean): boolean {
    if (this.atlas.hasUrgentWork) {
      this.atlas.paint(PART_SECONDS)
      return true
    }
    if (this.comesInParts && this.covers.hasWork) {
      if (this.covers.paint(COVERS_IN_A_FRAME)) this.dressAll()
      return true
    }
    return this.print(this.withoutPrint().filter(needsPrint).slice(0, TITLES_IN_A_PART))
  }

  /** The first texts aren't complete. */
  get isWithoutTexts(): boolean {
    return this.isInParts
  }

  /** A book on a visible board still waits for its picture from the network. */
  get isWaitingForCovers(): boolean {
    for (const { place } of this.actors.values()) if (this.boards.isInView(place) && this.covers.isLoading(place.book, positionOf(place) === 'face-out')) return true
    return false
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
    if (this.isPaintedInFrame(this.paint)) return this.atlas.hasUrgentWork
    if (this.atlas.paint(seconds)) this.showTexts()
    return this.atlas.hasUrgentWork
  }

  /**
   * Draws texts and titles of the hidden boards next to the view. The room calls it at rest, because this work would make the frames of a motion long.
   *
   * @returns `false` when nothing is missing
   */
  paintHidden(end: number): boolean {
    if (!this.atlas.hasWork) {
      const bare = this.withoutPrint()
      if (!this.print(bare.slice(0, TITLES_IN_A_FRAME))) return false
      // The reader sees this one, so the room draws it, and the other ones in the view with it.
      if (bare[0] && this.boards.isInView(bare[0].place)) this.motor.start(this.printSome)
      return true
    }
    if (this.atlas.paintHidden(end)) this.showTexts()
    return true
  }

  /**
   * The items near the view whose cover has no print. The ones in the view are the first. An item that the reader sees keeps its look when its
   * picture arrives, so it doesn't wait for the picture. The other ones do.
   */
  private withoutPrint(): Actor[] {
    const bare = [...this.actors.values()].filter(({ picture }) => picture === null)
    const isSeen = ({ place }: Actor) => !this.motor.isHurried && this.boards.isInView(place)
    return [...bare.filter(isSeen), ...bare.filter((actor) => !isSeen(actor) && !this.covers.isLoading(actor.place.book))]
  }

  /**
   * Prints some covers in each drawn frame, until each one in the view has its print. A late frame has several steps, and all of them together
   * print no more. It is a motion, so the room isn't at rest before the last one of them is on the screen.
   */
  private readonly printSome = (): boolean => {
    if (this.motor.isHurried || this.comesInParts) return false
    const { frame } = this.motor
    if (this.printedFrame !== frame) {
      this.printedFrame = frame
      if (!this.print(this.withoutPrint().slice(0, TITLES_IN_A_FRAME))) return false
    }
    return this.isPrintMissing
  }

  /** The reader sees an item without its print. Only a side of its cover can be in the view. */
  private get isPrintMissing(): boolean {
    const [first] = this.withoutPrint()
    return first !== undefined && this.boards.isInView(first.place)
  }

  /**
   * Each item that isn't at rest on its board has its print. The ones that only stand there get it in the next frames, because all of them
   * together make a frame of a motion long. Behind the shutter, the reader sees none, and a picture can still come.
   */
  private printMoving() {
    if (this.motor.isHurried || this.comesInParts) return
    this.print([...this.actors.values()].filter((actor) => actor.picture === null && (actor.mode !== 'shelf' || actor.isAway)))
    if (this.isPrintMissing) this.motor.start(this.printSome)
  }

  /**
   * Print is on a cover from the moment when the cover exists, whether the reader sees the cover or not. So a book has its drawn title before it
   * moves, and no turn shows an empty board. Most titles are drawn behind the shutter or at rest. Only a book that moves before that gets its
   * title in the step that starts its motion.
   *
   * @param bare items without a print
   * @returns `false` when none of them got one, because the texture is full
   */
  private print(bare: readonly Actor[]): boolean {
    if (bare.length === 0) return false
    this.covers.drawTitles(bare.map(({ place }) => place.book))
    for (const actor of bare) {
      this.dress(actor)
      this.instances.writePictures(actor)
    }
    this.instances.uploadPictures()
    return bare.some(({ picture }) => picture !== null)
  }

  private showTexts() {
    for (const actor of this.actors.values()) {
      const target = this.atlas.find(actor.printed)?.isPainted ? 1 : 0
      if (actor.text.target !== target) {
        if (target === 1 && !this.comesInParts && !this.isInParts && this.boards.isInView(actor.place)) {
          actor.text.aim(1)
          this.wake(actor)
        } else actor.text.jump(target)
      }
      this.instances.writePictures(actor)
    }
    this.instances.uploadPictures()
  }

  /**
   * A late frame has several steps, and a frame behind the shut door has many. Each kind of picture goes to the graphics card one time in a frame,
   * so no frame gets long. Only a hidden page without the door draws in each step.
   */
  private isPaintedInFrame(motion: unknown): boolean {
    if (this.motor.isHurried && !this.isCovered) return false
    const { frame } = this.motor
    if (this.paintedFrames.get(motion) === frame) return true
    this.paintedFrames.set(motion, frame)
    return false
  }

  private readonly paintCovers = (): boolean => (this.isPaintedInFrame(this.paintCovers) ? this.covers.hasWork : this.paintSomeCovers())

  private paintSomeCovers(): boolean {
    if (this.covers.paint(this.motor.isHurried ? COVERS_IN_A_FRAME : undefined)) this.dressAll()
    return this.covers.hasWork
  }

  /**
   * Draws the covers that arrived while the room is at rest. It asks for no frame: no book that the reader can see
   * changes, and an upload during a motion would make its frame long.
   */
  private paintAtRest() {
    this.coverTimer ??= setTimeout(() => {
      this.coverTimer = undefined
      if (this.motor.isMoving || this.paintSomeCovers()) this.paintAtRest()
    }, COVER_PAINT_MS)
  }

  /** Gives each book the best cover that it can have now. */
  dressAll() {
    for (const actor of this.actors.values()) {
      this.dress(actor)
      this.instances.writePictures(actor)
    }
    this.instances.uploadPictures()
    this.printMoving()
  }

  /** A book that the reader saw without its picture keeps its look until the reader takes it. */
  private dress(actor: Actor) {
    const { place: { book }, position, picture } = actor
    // The reader sees this front from now on, so it has its picture, or its drawn title when the picture isn't there yet.
    const isShown = position === 'face-out'
    if (isShown && !this.covers.isPicture(picture) && !this.covers.isLarge(picture)) {
      this.covers.paintNow(book, true)
      this.plain.delete(book.itemId)
      this.covers.drawTitle(book, true)
    }
    // A book that turns away from its front keeps the print of its front: the reader still sees the cover, and nothing on it may change.
    const isFront = isShown || this.covers.isLarge(picture)
    const next = this.plain.has(book.itemId) ? this.covers.titleOf(book, isFront) : this.covers.coverOf(book, isFront)
    // The reader gave the item in the hand another picture. Until it is there, the item keeps the old one.
    if (actor.isAway && book.smallCoverUrl && this.covers.isPicture(picture) && !this.covers.isPicture(next)) return
    // The sharper picture of a front that the reader sees can come at rest.
    if (isShown && picture !== null && next !== picture && (actor.mode !== 'shelf' || this.boards.isInView(actor.place))) this.motor.redraw()
    actor.picture = next
  }

  /** Notes the books that the reader sees without their pictures. Behind the shutter, the reader sees none. */
  private notePlainBooks() {
    if (this.motor.isHurried) return
    for (const actor of this.actors.values()) {
      if (this.covers.isPicture(actor.picture)) continue
      if (actor.mode !== 'shelf' || actor.isAway || this.boards.isInView(actor.place)) this.plain.add(actor.place.book.itemId)
    }
  }

  /** The shutter is about to lift. Each picture that arrived until now is on its book in the first frame. */
  reveal() {
    if (this.comesInParts) return
    if (this.covers.hasWork) {
      this.covers.paint(Infinity)
      this.dressAll()
      this.motor.redraw()
    }
    this.notePlainBooks()
    // The shutter still hides the room, so all of them can come together.
    this.print(this.withoutPrint().filter(({ place }) => this.boards.isInView(place)))
    this.printMoving()
  }

  /** The texts with these letters are drawn again. */
  lettersChanged(hasNew: HasNewLetter) {
    this.kind.edge.forget()
    this.atlas.repaint((book) => hasNew(...textsOf(book)))
    this.motor.start(this.paint)
  }

  /** The place of a board in the room. */
  get racks(): Readonly<Record<Area, Rack>> {
    return this.boards.racks
  }

  ledgeOf(place: Pick<Place, 'area' | 'board'>): Ledge {
    return this.boards.ledgeOf(place)
  }

  floorOf(place: Pick<Place, 'area' | 'board'>): number {
    return this.ledgeOf(place).y
  }

  /** The depth where a book of a board can go to the side on its way to the reader, while the boards stand still. A book of the cart passes the crate at once. */
  clearOf(itemId: string): number {
    const place = this.boards.of(itemId)
    if (!place) return FRONT_MM
    return Math.max(place.area === 'cart' ? BEFORE_CRATE_MM : 0, this.boards.racks[place.area].depth + FRONT_MM)
  }

  /**
   * The depth in front of the furniture between two places, also while its boards move.
   *
   * @param bottom the lowest height of the thing that passes. Without it, the low counter doesn't count.
   */
  clearAt(left: number, right: number, bottom?: number): number {
    return this.boards.clearAt(left, right, bottom)
  }

  /** The upper edge of the highest item in the crate between two places. Without an item there, it is `-Infinity`. */
  topInCrate(left: number, right: number): number {
    const regions = [...this.actors.values()].filter(({ mode }) => mode === 'crate').map((actor) => this.regionOf(actor.pose, actor))
    return Math.max(-Infinity, ...regions.filter((region) => region.left < right && region.right > left).map(({ top }) => top))
  }

  /** The height to which a thing comes out of the crate before it goes to the reader. The counter beside the crate can be higher than the crate. */
  get crateExit(): number {
    return Math.max(this.crateTop, (this.boards.counter?.top ?? 0) + OVER_COUNTER_MM)
  }

  /**
   * The share of the way to the side for a thing that goes to the reader. From a board that is lower than the counter, it goes up first, and then over
   * the counter.
   *
   * @param way the share of the way up @param from the height of the lower edge at the start @param to its height at the end
   */
  asideAt(way: number, from: number, to: number): number {
    return shareOver((this.boards.counter?.top ?? -Infinity) + OVER_COUNTER_MM, way, from, to)
  }

  /** A thing in front of the counter of the lift, and lower than its top, stays in front of this depth. */
  get counterFront(): number {
    return this.boards.counter?.front ?? 0
  }

  /** @param isSeen the edge of the opening doesn't cut the book, so it can be in front of the low counter */
  private clearBetween(actor: Actor, from: Pose, to: { x: number; y: number }, isSeen = false): number {
    const { left, right, bottom } = this.regionOf(from, actor, to)
    return this.boards.clearAt(left, right, isSeen ? bottom : Infinity)
  }

  /** The first lane in front of the furniture where the book is, where it goes, and between them. */
  private leastLane(actor: Actor): number {
    const { pose, place, handGoal } = actor
    // A book that the hand just let go is on its way to its place, and the hand can be beside the wheel at that moment.
    return firstLane(this.clearBetween(actor, pose, actor === this.held ? handGoal : { x: place.x, y: pose.y }))
  }

  private uploadMatrices() {
    this.instances.uploadMatrices()
    this.onChange()
  }

  private readonly step = (seconds: number): boolean => {
    let isGone = false
    this.release()
    this.runShuffle(seconds)
    this.shiftCrate()
    this.liftStacks()
    if (!this.motor.isHurried && !this.comesInParts) this.print([...this.moving].filter(({ mode, picture }) => mode !== 'shelf' && picture === null))
    const rows = new Set<Place>()
    const states = new Map<Actor, ReturnType<Actor['step']>>()
    // The books in front of the shelf move first. The ones on the boards then see which space is free.
    for (const isOnShelf of [false, true]) {
      for (const actor of this.moving) {
        if ((actor.mode === 'shelf') !== isOnShelf || states.has(actor)) continue
        if (actor.isBehind) this.limitTip(actor)
        actor.overhang.aim(this.overhangOf(actor))
        states.set(actor, actor.step(actor.mode === 'hand' ? seconds / this.pace : seconds, this.isOpen))
        if (isOnShelf) rows.add(actor.place)
      }
    }
    this.fitRows(rows, seconds)
    const isTrapMoving = this.trap?.step(seconds, this.onTheTrap, this.isGapShown) ?? false
    this.onTrap()
    for (const [actor, stepped] of states) {
      // With reduced motion, a book is at its place after one step, but a book that is half in its gap can hold it back.
      const state = stepped === 'rest' && actor.isHeldBack ? 'moving' : stepped
      if (state === 'rest') {
        actor.rememberPlace()
        this.moving.delete(actor)
      }
      if (state === 'landed') this.land(actor)
      if (state === 'given') {
        this.onGiven(actor.weight)
        if (actor.mustSink) actor.sink(true)
        else if (actor.mustPlunge) this.plunge(actor)
      }
      if (state === 'stood') playSound(this.kind.sounds.land, { weight: actor.weight * 0.6 })
      const isHidden = state !== 'moving' && !this.boards.isNearView(actor.place) && !this.isBusy(actor)
      if (state === 'gone' || isHidden) {
        this.remove(actor)
        isGone = true
        continue
      }
      if (actor.hasNewSize) this.instances.writeSize(actor)
      this.instances.writeMatrices(actor)
      this.instances.writeTraits(actor)
      this.instances.writeShares(actor)
    }
    if (isGone) this.mount()
    this.instances.uploadSizes()
    this.instances.uploadTraits()
    this.uploadMatrices()
    if (this.counterLift && (this.counterLift.run.load !== null || !this.counterLift.run.isShut)) this.counterLift.wake()
    // While the reader has a book, the new ones wait without a frame.
    return this.moving.size > 0 || isTrapMoving || this.isStripLeaving() || (this.queue.size > 0 && this.awayId === null)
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
      if (shuffle.time < shuffle.gateAt && shuffle.time + seconds >= shuffle.gateAt && !this.isDusterAway(depthOf(shuffle))) return
      shuffle.time += seconds
      return
    }
    const isBlocked =
      !this.areLabelsStill() ||
      this.isLabelBefore() ||
      !this.isWayFree(depthOf(shuffle), true) ||
      [...this.actors.values()].some((actor) => {
        if (actor.isRiding) return actor.isLifting || !this.isStackOpen(actor) || !this.isLiftClear(this.wayOf(actor)) || [this.regionOf(actor.pose, actor), this.goalRegionOf(actor)].some((region) => this.isShown(actor.cutArea, region.bottom, region.top - region.bottom) && !this.isTrolleyAside(region))
        if (!isAlone(actor)) return false
        if (actor.isGiven) return actor.isPassing && actor.lane < shuffle.lanes
        // The other single books are in front of the group before it starts, and the ones that leave are gone.
        return actor.isGoingAway || actor.isGoingIn || actor.isOnLift || !actor.isInLane
      })
    if (!isBlocked) shuffle.time = seconds
  }

  /** The way of a flying book is free. */
  private readonly isOpen = (actor: Actor, gate: Gate): boolean => {
    if (gate === 'column') return actor.isOnLift ? this.leaveLift(actor) : this.leaveRow(actor)
    // A book from the lift goes across in front of its flaps.
    if (gate === 'still' && !this.isPastLift(actor) && !this.isLiftClear(this.wayOf(actor))) return false
    if (gate === 'still') {
      const isFree = this.isOpen(actor, 'way') && this.isPlaceReady(actor)
      if (isFree) this.onAcross(actor.place)
      return isFree
    }
    if (gate === 'deck') return this.isTrolleyHere() && this.isOpen(actor, 'way')
    if (gate === 'trap') return this.trap?.isOpen(actor.cratePose.x - DRIFT_MM, actor.cratePose.x + actor.size.thickness) ?? true
    if (gate === 'strip') return this.isStripAway()
    if (gate === 'lift') return this.counterLift?.space.platform.isRising !== false
    if (gate === 'stack') return this.isStackOpen(actor)
    if (gate === 'way') {
      // A book of a lane further in front is on its way through this lane already, so it can't wait for this one.
      const way = actor.mode === 'hand' ? this.regionOf(actor.pose, actor, actor.handGoal) : this.wayOf(actor)
      const back = actor.pose.z - actor.width
      return ![...this.moving].some((other) => other !== actor && other.lane > actor.lane && (other.isGoingIn ? other.pose.z > back : other.hasLane && !other.isInLane && (other.mode === 'hand' || other.isPassing)) && isMeeting(way, this.wayOf(other)))
    }
    if (gate === 'side') {
      const back = actor.pose.z - actor.width
      return !this.shuffle && ![...this.actors.values()].some((other) => other !== actor && ((isAlone(other) && other.lane < actor.lane) || (other.isGoingIn && other.pose.z > back)))
    }
    const region = this.regionOf(actor.pose, actor)
    for (const other of this.actors.values()) {
      if (other === actor || (other.mode !== 'hand' && other.mode !== 'flight') || other.isBehindLanes || other.isInside || (other.isBehind && !other.hasLane)) continue
      // Only a book in a lane nearer to the shelf is in the way.
      if (isAlone(other) && isAlone(actor) ? other.lane >= actor.lane : other.order >= actor.order) continue
      if (isMeeting(region, this.wayOf(other))) return false
    }
    if (gate === 'crate' && actor.isKept && (this.mustShift || this.trap?.isShut === false || [...this.actors.values()].some((other) => other.mode === 'crate' && !other.standX.isAtRest))) return false
    if (gate === 'crate') return ![...this.actors.values()].some((other) => other !== actor && (other.isAtCrate || other.isLeavingCrate || (other.isGiven && other.lane < actor.lane)) && isBeside(other, actor))
    if (!this.areLabelsStill() || !this.isLiftClear(this.goalRegionOf(actor)) || !this.isTrolleyAside(this.goalRegionOf(actor))) return false
    if (!(actor.isInGroup ? this.areDoorsStill() : this.isWayFree(0, false)) || (actor.isDropping && !this.isShownWhole(actor))) return false
    if (!this.hasAirInStack(actor)) return false
    const own = actor.wantedSpace
    const [left, right]: [RowBook[], RowBook[]] = [[], []]
    for (const { book: beside, placeX } of this.rowOf(actor.place)) if (beside.owner !== actor && !isSameStack(beside.owner, actor)) (placeX < own.x ? left : right).push(beside)
    if (hasGap(own, left, right)) return true
    // A head that is out needs more space than the layout has.
    this.tipOutAgain()
    return false
  }

  /** The items on a board that an item in a stack passes when it comes straight out or goes straight in. */
  private inColumn(actor: Actor): Actor[] {
    const { left, right } = frontOf(actor.pose, actor.size)
    return [...this.actors.values()].filter((other) => {
      if (other === actor || other.mode !== 'shelf' || other.isAway || other.stance !== 'lying' || Math.abs(other.pose.y - actor.pose.y) > this.row / 2 + actor.size.height) return false
      const front = frontOf(other.pose, other.size)
      return front.left < right - 1 && left < front.right - 1 && Math.abs(this.floorOf(other.place) - actor.pose.y) < this.row - tokens['size.plank']
    })
  }

  /** The items above this one lie on it, and none is still over a gap below its height, so it can slide out. */
  private isStackOpen(actor: Actor): boolean {
    if (!this.kind.stack || actor.stance !== 'lying') return true
    const isOpen = this.inColumn(actor).every(({ pose: { y } }) => y <= actor.pose.y || y >= actor.pose.y + actor.size.thickness - SLIDE_MM)
    if (!isOpen && actor.mode === 'shelf') this.askForAir(actor)
    return isOpen
  }

  /** The items above the place of this one are in the air, and the ones below it are at rest. */
  private hasAirInStack(actor: Actor): boolean {
    const { place, position, size } = actor
    const { stack } = this.kind
    if (!stack || position !== 'lying') return true
    const below = belowOf(place)
    const isOpen = [...this.actors.values()].every((other) => {
      if (other === actor || other.mode !== 'shelf' || other.isAway || !isSameStack(other, actor)) return true
      const own = belowOf(other.place)
      return own < below ? other.level.value <= own + SETTLED_MM : other.level.value >= below + size.thickness + stack.air - SETTLED_MM
    })
    if (!isOpen && actor.mode === 'shelf') this.askForAir(actor)
    return isOpen
  }

  /** The item of the reader has no motion of its own on the board, so it asks again in each frame until its way is free. */
  private askForAir(actor: Actor) {
    this.asking = { actor, frame: this.motor.frame }
    this.motor.start(this.step)
  }

  /** The height of an item in its stack. The reader can have one of the items below, and the others lie on each other until it comes back. */
  private levelWithout(actor: Actor, away: Actor | undefined): number {
    const own = belowOf(actor.place)
    return away !== undefined && isSameStack(away, actor) && belowOf(away.place) < own ? own - away.size.thickness : own
  }

  /**
   * What the ribbon of an item needs, see `Actor.overhang`. For a lying one: how far the item below it stands out to the reader, with its own ribbon, or 0
   * on a board. For the others: how far the ribbon is pulled in, so that it doesn't cover the words of a shelf label.
   */
  private overhangOf(actor: Actor): number {
    const { place: { book, area }, position, rest } = actor
    const { ribbon } = this.kind
    if (!book.ribbon || !ribbon) return 0
    if (actor.keepsRibbonIn) return PULLED_IN_MM
    if (position !== 'lying') {
      const half = actor.size.thickness / 2
      const [middle, floor] = [actor.place.x + half, this.floorOf(actor.place) - this.racks.bookcase.opening.top - this.boards.positionOf('bookcase')]
      const isOverLabel = area === 'bookcase' && this.labels.some(({ x, y }) => Math.abs(y - floor) < tokens['size.plank'] && Math.abs(x - middle) < LABEL_HALF_MM + half)
      return isOverLabel ? Math.max(0, ribbon.lengthOf(book) + rest - OVER_LABEL_MM) : 0
    }
    const own = belowOf(actor.place)
    const under = [...this.actors.values()].filter((other) => other.mode === 'shelf' && !other.isAway && isSameStack(other, actor) && belowOf(other.place) < own)
    const next = under.sort((one, other) => belowOf(other.place) - belowOf(one.place))[0]
    return next ? next.rest - actor.rest + (next.place.book.ribbon ? RIBBON_OUT_MM : 0) : 0
  }

  /** The ribbons of the items at rest hang over what is below them. */
  private layRibbons() {
    for (const actor of this.actors.values()) if (!this.moving.has(actor)) actor.overhang.jump(this.overhangOf(actor))
  }

  /** The shelf labels have other places. The ribbons above them go in, and the others come out again. */
  followLabels(labels: readonly { x: number; y: number }[]) {
    this.labels = labels
    for (const actor of this.actors.values()) if (actor.mode === 'shelf' && Math.abs(actor.overhang.target - this.overhangOf(actor)) > 0.01) this.wake(actor)
  }

  /** What the ribbon of an item hangs over, for the item in front of the reader. */
  ribbonRest(itemId: string): number {
    return this.actors.get(itemId)?.overhang.value ?? 0
  }

  /**
   * An item slides out from below the ones above it: they lie on it until it is out, and then they come down. Only for an item that goes in, they go up first,
   * so there is a gap for it.
   */
  private liftStacks() {
    const { stack } = this.kind
    if (!stack) return
    const { asking } = this
    const away = this.awayId === null ? undefined : this.actors.get(this.awayId)
    const pulled = this.pulled?.inRow ? away : undefined
    const asked = asking && this.motor.frame - asking.frame <= 1 ? asking.actor : undefined
    const lying = [...this.actors.values()].filter((actor) => actor.stance === 'lying' || actor.position === 'lying')
    const crossing = lying.filter((actor) => actor === pulled || actor === asked || ((actor.mode === 'hand' || actor.mode === 'flight') && !actor.isGiven))
    for (const actor of lying) {
      if (actor.mode !== 'shelf' || actor.position !== 'lying' || actor === asked || actor.isAway) continue
      const own = belowOf(actor.place)
      let level = away === pulled || away === asked ? own : this.levelWithout(actor, away)
      for (const other of crossing) {
        const { thickness } = other.size
        const isComing = (other.mode === 'flight' && !other.isLeaving) || ((other === pulled || other === asked) && other.isAway)
        if (isComing && isSameStack(other, actor) && own > belowOf(other.place)) level = Math.max(level, own + stack.air)
        // It is still between the others, at the place that it leaves.
        if (other.isClear || other.stance !== 'lying' || actor.pose.y <= other.pose.y) continue
        const above = this.inColumn(other).filter(({ pose: { y } }) => y > other.pose.y)
        if (!above.includes(actor)) continue
        // The ones above it go up together. Their places can already be the ones without it.
        const lowest = Math.min(...above.map(({ place }) => belowOf(place)))
        level = Math.max(level, other.pose.y - this.floorOf(actor.place) - actor.rules.rise + thickness + own - lowest)
      }
      if (actor.level.target === level) continue
      actor.level.aim(level)
      this.wake(actor)
    }
  }

  /** The flaps of the lift are shut, or this part of the front is beside them. */
  private isLiftClear(region: Region): boolean {
    return !this.counterLift || this.counterLift.run.isShut || !isMeeting(region, this.counterLift.region)
  }

  /** The lift is open under the bay of this book. The board can travel, so the height of the book doesn't count. */
  private isOverLift(actor: Actor): boolean {
    const { left, right } = this.regionOf(actor.pose, actor)
    return !this.isLiftClear({ left, right, bottom: -Infinity, top: Infinity })
  }

  /** The head under the pointer goes back when the lift opens, and it comes out again when the lift is shut. */
  followLift() {
    const isOpen = this.counterLift?.run.isShut === false
    if (isOpen === this.wasLiftOpen) return
    this.wasLiftOpen = isOpen
    this.tipOutAgain()
  }

  /** The book is so far in front that it passes the open flaps. */
  private isPastLift(actor: Actor): boolean {
    return actor.lane > 0 && actor.hasLane && actor.isInLane && !actor.isGoingIn
  }

  /** The part of the front that the book covers at the end of its way. */
  private goalRegionOf(actor: Actor): Region {
    return this.regionOf({ ...actor.pose, ...actor.end }, actor, actor.end)
  }

  /** The book is on its way through the place of the flaps, or it goes there. */
  private isCrossingLift(actor: Actor, { region }: Lift): boolean {
    if ((actor.mode !== 'hand' && actor.mode !== 'flight') || actor.isOnLift || actor.isAtCrate || actor.isInside) return false
    if (!this.isPastLift(actor)) return isMeeting(this.wayOf(actor), region)
    return actor.mode === 'flight' && !actor.isLeaving && isMeeting(this.goalRegionOf(actor), region)
  }

  /** What the lift waits for. It asks in each frame in which it can move. */
  readonly needsOfLift = (): LiftNeeds => {
    const { counterLift: lift } = this
    if (!lift) return { isCrossed: false, hasNext: false }
    const { load, winch } = lift.run
    if (load !== null && !lift.run.isGuest && !this.actors.get(load)?.isOnLift) lift.run.leave(load)
    // A change of the library goes before the next thing, and it can wait for the shut flaps: the reader takes a book from behind them.
    const hasNext = !this.isBlocked && !this.isPaused() && this.queue.size > 0
    return {
      // The way to the front must be free before the thing comes up, because it can't wait between the flaps for something that waits for them.
      isCrossed: winch.isDown && (!this.areDoorsStill() || !this.areLabelsStill() || !this.isWayFree(0, false) || [...this.actors.values()].some((actor) => this.isCrossingLift(actor, lift))),
      hasNext: hasNext && !lift.run.isShut,
    }
  }

  /** The part of the front that a book covers on its way from one point to another one. */
  private regionOf(pose: Pose, actor: Actor, end: { x: number; y: number } = pose): Region {
    const { place: { placed }, size, width, stance, position } = actor
    if (stance === 'lying' || (position === 'lying' && end !== pose)) {
      const [first, last] = [frontOf(pose, size), frontOf({ ...pose, ...end }, size)]
      return { left: Math.min(first.left, last.left), right: Math.max(first.right, last.right), bottom: Math.min(first.bottom, last.bottom), top: Math.max(first.top, last.top) }
    }
    // At its place, the book can lean more than now.
    const beside = size.height * Math.sin(Math.max(Math.abs(pose.lean), end === pose ? 0 : Math.abs(placed.leanDegrees) * RADIANS))
    return {
      left: Math.min(pose.x, end.x) - beside,
      right: Math.max(pose.x, end.x) + size.thickness + beside + reachBeside(width, end === pose ? pose.yaw : actor.awayYaw),
      bottom: Math.min(pose.y, end.y),
      top: Math.max(pose.y, end.y) + size.height,
    }
  }

  /** The books on a board and the ones that are half in it, with the places where they belong. */
  private rowOf(place: Pick<Place, 'area' | 'board'>): { book: RowBook & { owner: Actor | null }; placeX: number }[] {
    const row: { book: RowBook & { owner: Actor | null }; placeX: number }[] = []
    const floor = this.floorOf(place)
    const stacks = new Map<string, RowBook>()
    for (const actor of this.actors.values()) {
      if (actor.isAway) continue
      if (actor.mode === 'shelf' ? actor.place.area === place.area && actor.place.board === place.board : isInBoard(actor, floor)) {
        const { stack } = actor.place
        // An item that comes out or goes in isn't a part of the block: it can still be at another place of the row, and the block slides.
        const isInBlock = stack !== undefined && actor.stance === 'lying' && actor.mode === 'shelf'
        const block = isInBlock ? stacks.get(stack.id) : undefined
        const book: RowBook & { owner: Actor | null } = { ...actor.rowBook, owner: actor }
        // An item in a stack is over the board, and so is a book that falls the last millimeters onto it.
        if (actor.mode !== 'shelf' || actor.stance === 'lying') book.height += Math.max(0, actor.pose.y - floor)
        if (block) {
          // A stack is one block in its row, as wide as its widest item, and all its items move with it.
          block.thickness = Math.max(block.thickness, book.thickness)
          block.height = Math.max(block.height, book.height)
          continue
        }
        if (isInBlock) stacks.set(stack.id, book)
        row.push({ book, placeX: actor.mode === 'shelf' ? actor.place.x : book.x })
      }
    }
    const inRow = this.pulled?.inRow
    const away = this.awayId === null ? undefined : this.actors.get(this.awayId)?.place.stack
    if (inRow && !(away && stacks.has(away.id)) && Math.abs((this.pulled?.y ?? 0) - floor) < NEAR_FLOOR_MM) row.push({ book: { ...inRow, owner: null }, placeX: inRow.x })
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
        // With reduced motion, the books change their places in one frame, so none of them is in the way of another one.
        if (prefersReducedMotion() && !inside.some(({ isFixed }) => isFixed)) continue
        moveRow(inside, sides)
        for (const book of inside) {
          if (book.isFixed || !book.owner || !this.moving.has(book.owner)) continue
          const { owner } = book
          owner.fit(book, seconds)
          for (const other of this.moving) if (other !== owner && other.mode === 'shelf' && isSameStack(other, owner)) other.fit({ ...book, x: owner.x.value }, seconds)
        }
      }
    }
  }

  /** The reader left. Nobody sees the titles in the crate then, and the books come back with the next reader who has them. */
  sinkAll() {
    this.hasShownCrate = false
    this.hasLeft = this.isEmptied = true
    for (const actor of this.actors.values()) {
      if (!actor.isGiven || actor.isPlunging) continue
      actor.isKept = false
      actor.sink()
      this.wake(actor)
    }
  }

  private land(actor: Actor) {
    this.tipOutAgain()
    if (!actor.isSilent) {
      playSound(this.kind.sounds.land, { weight: actor.weight })
      for (const other of pushNeighbors(actor, this.neighborOf)) this.wake(other)
      this.onLanded(actor.place.book.itemId)
    }
    // A long list of new books is a quiet row of thuds.
    else if (actor.hasEmerged && performance.now() - this.lastThud > THUD_MS) {
      this.lastThud = performance.now()
      playSound(this.kind.sounds.land, { weight: actor.weight * 0.5 })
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
    if (actor.isKept) {
      this.motor.start(this.step)
      return
    }
    if (actor.mode === 'deck') {
      actor.standY.aim(this.isLoose(itemId) && (itemId === this.hoveredId || itemId === this.focusedId) ? HOVERED_MM : 0)
      this.wake(actor)
      return
    }
    this.limitTip(actor)
    // While other books or the trolley are in front of the row, no head comes out of it.
    const isOut = this.shuffle === null && !this.isBehindTrolley(actor) && !this.isBehindCard(actor) && !this.isOverLift(actor) && !this.isGapWanted(actor) && (itemId === this.hoveredId || itemId === this.focusedId)
    const { hover } = actor.rules
    actor.tip.aim(isOut && hover.isTipping ? Math.min(tokens['motion.tip'] * RADIANS, actor.mostTip) : 0)
    actor.pull.aim(actor.rest + (isOut ? hover.out : 0))
    if (hover.up > 0 && actor.mode === 'shelf') actor.level.aim(belowOf(actor.place) + (isOut ? hover.up : 0))
    this.wake(actor)
  }

  private isBehindTrolley(actor: Actor): boolean {
    const { trolley } = this.boards
    return actor.mode === 'shelf' && trolley !== null && isMeeting(this.regionOf(actor.pose, actor), { ...trolley, bottom: -Infinity })
  }

  /** The back of the head comes up when a book tips. It would go into the book that it leans on, or into a higher one that leans over it. */
  private limitTip(actor: Actor) {
    actor.tipLimit = Infinity
    if (actor.stance !== 'standing' || actor.isAtDeck) return
    const own = actor.rowBook
    const beside: Partial<Record<1 | -1, RowBook & { owner: Actor | null }>> = {}
    // A book in the hand has no place in the library, so the books beside it come from the row.
    for (const { book } of this.rowOf(this.standOf(actor))) {
      if (book.owner === actor) continue
      const step = book.x > own.x ? 1 : -1
      const nearest = beside[step]
      if (!nearest || (book.x - nearest.x) * step < 0) beside[step] = book
    }
    for (const step of [1, -1] as const) {
      const other = beside[step]
      if (!other) continue
      const target = other.owner?.mode === 'shelf' ? other.owner.lean.target : other.lean
      const isOver = other.height * Math.cos(target) >= actor.size.height
      const lean = Math.max(-actor.lean.target * step, -actor.pose.lean * step, isOver ? Math.max(target * step, other.lean * step, other.wantedLean * step) : 0)
      if (lean > 0) actor.tipLimit = Math.min(actor.tipLimit, Math.asin(Math.min(1, TIP_SLACK_MM / (actor.width * Math.tan(lean)))))
    }
  }

  /** The board where the book is now. The place of a book in the hand is where it would go. */
  private standOf({ mode, place, pose }: Actor): Pick<Place, 'area' | 'board'> {
    if (mode === 'shelf') return place
    const area = this.sideOf(pose.x) === 'cart' ? 'cart' : 'bookcase'
    return { area, board: this.boards.boardAt(area, pose) }
  }

  /** A book goes to the same board. */
  private isGapWanted({ place: { area, board } }: Actor): boolean {
    return [...this.moving].some(({ isAtGap, place }) => isAtGap && place.area === area && place.board === board)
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
    this.handLeast = this.leastLane(actor)
    actor.take()
    playSound(this.kind.sounds.lift, { weight: actor.weight })
    this.wake(actor)
  }

  /** The first lane in front of all books that are on their way now, so a later book is never behind an earlier one. */
  private nextLane(actor: Actor | null, held: Actor | null = null): number {
    const lanes = [...this.actors.values()].map((other) => (other === actor || other === held || !isAlone(other) || !other.hasLane || (other.isLast && actor?.isGoingAway === true) ? 0 : other.usedLane + (other.isGoingAway ? 2 : 1)))
    // A group that didn't start yet lets the books go that leave.
    const isFirst = actor?.isGoingAway === true && this.shuffle?.time === 0
    return Math.max(actor ? this.leastLane(actor) : 1, isFirst ? 0 : (this.shuffle?.lanes ?? 0), ...lanes)
  }

  private takeLane(actor: Actor) {
    const isOut = actor.mode !== 'shelf' && actor.mode !== 'deck' && actor.isClear && !actor.isAtCrate
    actor.setLane(Math.max(isOut ? actor.lane : 1, this.nextLane(actor)))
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
    held.carryTo(x, Math.max(y, tokens['size.floor'] + OVER_FLOOR_MM))
    this.passFurniture(held)
    this.wakeFlights()
    this.wake(held)
  }

  /** The hand goes further out before it comes in front of a deeper piece of furniture, and back in when it left it. */
  private passFurniture(held: Actor) {
    const least = this.leastLane(held)
    const isLeaving = least < this.handLeast
    if (isLeaving) {
      const { left, right } = this.regionOf(held.pose, held, held.handGoal)
      if (firstLane(this.boards.clearAt(left - LEAVE_MM, right + LEAVE_MM)) > least) return
    }
    this.handLeast = least
    if (isLeaving) this.easeHand()
    else if (held.lane < least) held.setLane(this.nextLane(held))
  }

  /** The cart pushes a book back that it doesn't take. */
  refuse() {
    const { held } = this
    if (!held) return
    held.handLean.push(tokens['motion.shake-angle'] * RADIANS * 34)
    held.handX.push(-700)
    this.wake(held)
  }

  /** The item can't turn. It comes out a little and goes back. */
  refuseTurn(itemId: string) {
    const actor = this.actors.get(itemId)
    if (actor?.mode !== 'shelf') return
    // A thing in a groove can only go up, as under the pointer.
    if (actor.rules.hover.up > 0) actor.level.push(REFUSED_TURN_SPEED / 3)
    else actor.pull.push(REFUSED_TURN_SPEED)
    this.wake(actor)
  }

  /** The reader has the book, so its place is empty. */
  setAway(itemId: string | null) {
    const before = this.awayId === null ? undefined : this.actors.get(this.awayId)
    this.awayId = itemId
    if (before) {
      before.isAway = false
      // A book of the crate is at its place there all the time.
      if (before.mode !== 'crate') before.settle()
      this.wake(before)
    }
    const actor = itemId === null ? undefined : this.actors.get(itemId)
    if (actor) {
      actor.isAway = true
      // The reader takes the book, so its picture is on it from now on. The book on the board is out of sight here.
      const { book } = actor.place
      this.covers.paintNow(book)
      this.plain.delete(book.itemId)
      this.dress(actor)
      this.print([actor].filter(({ picture }) => picture === null))
      if (!this.covers.isPicture(actor.picture)) this.plain.add(book.itemId)
      this.instances.writePictures(actor)
      this.instances.uploadPictures()
      this.wake(actor)
    }
    if (itemId === null) {
      this.setOpenness(0)
      this.pulled = null
      // The flights that waited for the reader go on.
      this.wakeFlights()
      this.motor.start(this.step)
    }
  }

  /** The other cases of a long series leave their boards with the first one, and come back with it. */
  setAwayWith(itemIds: readonly string[]) {
    const all = new Set([...itemIds, ...this.awayWith])
    this.awayWith.clear()
    for (const itemId of itemIds) this.awayWith.add(itemId)
    for (const itemId of all) {
      const actor = this.actors.get(itemId)
      if (!actor) continue
      actor.isAway = this.awayWith.has(itemId)
      if (!actor.isAway) actor.settle()
      this.wake(actor)
    }
    this.motor.start(this.step)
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
    if (actor.mode === 'crate' && !(this.trap?.isShut !== false && actor.standX.isAtRest && !this.isCrateBusy)) return false
    if ([...this.moving].some((other) => other.mode === 'flight' && (other.isRiding || !other.isAtCrate))) return false
    if (!this.isStill(actor.place.area) || !this.areLabelsStill()) return false
    if (actor.mode === 'crate') return true
    if (!this.isTrolleyAside(isBack ? this.goalRegionOf(actor) : this.regionOf(actor.pose, actor))) return false
    if (!isBack) return this.isStackOpen(actor)
    if (!this.hasAirInStack(actor)) return false
    const own = actor.wantedSpace
    const { x } = own
    const row = this.rowOf(actor.place).filter(({ book: { owner } }) => owner !== null && !isSameStack(owner, actor))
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
    const leans = away?.mode === 'shelf' ? leansBeside(away, this.openness, this.neighborOf) : undefined
    for (const actor of this.actors.values()) {
      const target = actor.place.placed.leanDegrees * RADIANS + (leans?.get(actor) ?? 0)
      if (actor.lean.target === target) continue
      actor.lean.aim(target)
      this.wake(actor)
    }
  }

  /** The book stands on its board, or its board isn't near the view. */
  isOnBoard(itemId: string): boolean {
    const actor = this.actors.get(itemId)
    return !actor || (actor.isMotionSmall && actor.lean.isAtRest)
  }

  /** Where the book is on its board, for the start and the end of a pull-out. */
  poseOf(itemId: string): Pose | null {
    const crated = this.crated(itemId)
    if (crated) return crated.pose
    const waiting = this.actors.get(itemId)
    if (waiting?.mode === 'deck') return waiting.pose
    const place = this.boards.of(itemId)
    if (!place) return null
    const actor = this.actors.get(itemId)
    if (actor?.mode === 'shelf') return actor.pose
    return { ...new Actor(this.kind, place, this.boards, this.row - tokens['size.plank']).pose }
  }

  /** The board of the item is in the view, or it lies in the crate. */
  isInView(itemId: string): boolean {
    if (this.crated(itemId)) return true
    const place = this.boards.of(itemId)
    return !!place && this.boards.isInView(place)
  }

  /** The picture of an item for another mesh: its place in the texture of the covers, and what it is, see `shares` in `bookMaterial.ts`. */
  pictureOf(itemId: string): { rect: readonly number[]; front: number } | null {
    const { picture } = this.actors.get(itemId) ?? { picture: null }
    const cell = picture === null ? null : this.covers.cell(picture)
    return cell && picture !== null ? { rect: cell.rect, front: this.covers.isPicture(picture) ? 2 : 1 } : null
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

  /** The space of an item on its board. */
  spaceOf(place: Place): Region {
    const { width, height } = spaceOf(this.kind, place)
    const bottom = this.floorOf(place)
    return { left: place.x, right: place.x + width, bottom, top: bottom + height }
  }

  sizeOf(item: BookView): ItemSize {
    return this.kind.sizeOf(item)
  }

  /** The nearest book on a board that a ray hits. */
  pick(ray: Ray): Place | null {
    let nearest = Infinity
    let found: Place | null = null
    for (const actor of this.actors.values()) {
      if (actor.isAway || (actor.mode !== 'shelf' && actor.mode !== 'deck' && !(actor.isKept && actor.mode === 'crate'))) continue
      const distance = this.instances.distanceTo(actor, ray)
      if (distance >= nearest) continue
      const y = ray.origin.y + ray.direction.y * distance
      if (actor.mode === 'deck') {
        nearest = distance
        found = actor.place
        continue
      }
      if (actor.mode === 'crate') {
        // The front of the crate hides the lower part.
        if (y < this.crateTop) continue
        nearest = distance
        found = actor.place
        continue
      }
      const { top, bottom } = this.boards.racks[actor.place.area].opening
      if (y < bottom || y > top) continue
      nearest = distance
      found = actor.place
    }
    return found
  }

  /** The books near the view, for the tests. */
  get visible() {
    const away = this.awayId === null || this.pulled?.inRow ? undefined : this.actors.get(this.awayId)
    return [...this.actors.values()].map((actor) => ({
      place: actor.place,
      pose: actor.pose,
      front: actor.front,
      mode: actor.mode,
      phase: actor.phase,
      // A book that stays in the crate falls through a real hole.
      isSinking: actor.isAtCrate && !actor.isKept,
      isKept: actor.isKept,
      isAway: actor.isAway,
      position: actor.position,
      foot: actor.rules.rise + this.levelWithout(actor, away),
      marks: this.kind.marksOf(actor.place.book, actor.size, actor.position),
      isOut: actor.place.book.itemId === this.hoveredId || actor.hasFocus,
      hasRibbon: actor.hasCloth,
      hasCover: actor.picture !== null && this.covers.cell(actor.picture) !== null,
      hasPicture: this.covers.isPicture(actor.picture),
      isSharp: this.covers.isLarge(actor.picture),
      isPictureReady: !!actor.place.book.smallCoverUrl && this.covers.cell(actor.place.book.smallCoverUrl) !== null,
      printed: actor.printed,
      hasText: this.atlas.find(actor.printed)?.isPainted === true,
      ...this.instances.drawnOf(actor),
    }))
  }

  /** Draws some books or not, for the tests. */
  hide(itemIds: readonly string[], isHidden: boolean) {
    this.instances.hide(itemIds.flatMap((itemId) => this.actors.get(itemId) ?? []), isHidden)
  }

  dispose() {
    this.isDisposed = true
    for (const motion of [this.step, this.paint, this.paintCovers, this.printSome]) this.motor.stop(motion)
    clearTimeout(this.coverTimer)
    this.instances.dispose()
  }
}

/** The covers for one frame behind the shut door. */
const COVERS_IN_A_FRAME = 8
const nextFrame = () => new Promise((resolve) => { requestAnimationFrame(resolve) })
const nextTask = () => new Promise((resolve) => { setTimeout(resolve) })

/** A tipped book can press this much on a book that leans over it. */
const TIP_SLACK_MM = 0.05
/** A spring needs long for the last part of its way. */
const SETTLED_MM = 1
/** An item that comes down on another one can be this much lower for one frame. */
const SLIDE_MM = 0.2
/** A foot this near to a board is on it. */
const NEAR_FLOOR_MM = 60

/** A part of the book is still in the row of this board. A book over its drawer is in front of the lowest board, and one on the deck of the trolley is in front of the shelf there. */
function isInBoard(actor: Actor, floor: number): boolean {
  return !actor.isOnLift && !actor.isAtDeck && (actor.isGoingIn || !actor.isClear) && Math.abs(actor.pose.y - floor) < NEAR_FLOOR_MM
}

/** The depth in front of a group and of a book in the hand. */
const depthOf = ({ lanes }: RunningShuffle) => FRONT_MM + (lanes + 1) * LANE_MM

/** The book has its own way, and not the common one of a shuffle. */
function isAlone(actor: Actor): boolean {
  return actor.mode === 'hand' || (actor.mode === 'flight' && !actor.isRiding && !actor.isBehindLanes)
}

function isMeeting(first: Region, second: Region): boolean {
  return first.left < second.right && second.left < first.right && first.bottom < second.top && second.bottom < first.top
}

/** How far the ribbon of a lying book comes from its spine. A ribbon from above hangs in front of it. */
const RIBBON_OUT_MM = 6
/** A half of the width of a shelf label. */
const LABEL_HALF_MM = tokens['size.label-width'] / 2 + 9
/** Over a label, a ribbon ends so far in front of the resting place of its book: on the frame of the label, above its words. */
const OVER_LABEL_MM = 8.5
const isSameStack = (first: Actor | null, second: Actor) => first?.place.stack !== undefined && first.place.stack.id === second.place.stack?.id

/** The items of a stack have one place in their row, so their heights tell their order. It is much less than the distance of two items. */
const orderIn = (height: number) => height * 1e-6

/** Two books in the crate need the same space. */
function isBeside(first: Actor, second: Actor): boolean {
  const [a, b] = [first.cratePose.x, second.cratePose.x]
  return a < b + second.size.thickness - 0.2 && b < a + first.size.thickness - 0.2
}
