import type { PlacedBookView } from 'art-library-client'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { Spring } from '../springs.ts'
import type { ItemKind, ItemSize, Position, PositionOfKind } from './itemKind.ts'
import type { DrawnPart } from './ItemInstances.ts'
import type { RibbonGround } from './bookForm.ts'
import { createPose, mixPose, smooth, type Pose } from './pose.ts'
import { belowOf, frontOf, poseAt, positionOf, rulesOf, spaceOf, standing, type Unit } from './positions.ts'
import { RibbonSwing } from './RibbonSwing.ts'
import type { RowBook } from './rowSpace.ts'
import type { Ledge } from '../objects/wheelPlan.ts'
import { BEFORE_CRATE_MM, FRONT_MM, IN_SECONDS, moveOnTrack, type Shuffle, type Track } from './shuffle.ts'

export type Area = 'bookcase' | 'cart'

/** An item on a board. The names say "book", because the client calls the record of each item so. */
export interface Place extends Unit {
  placed: Pick<PlacedBookView, 'leanDegrees'>
  /** The ID of the named shelf or of the cart. */
  row: string
  area: Area
  /** The number of the board from the top of the furniture. */
  board: number
}

/** What an item must know about the furniture. */
export interface Ground {
  ledgeOf: (place: Pick<Place, 'area' | 'board'>) => Ledge
  /** The depth from which an item can go to the side in front of the furniture between two points. Behind it, the item can only come straight out or go straight in. */
  clearAt: (left: number, right: number) => number
  /**
   * How far something between two points is beside furniture that stands further out than this depth, in millimeters.
   *
   * @param bottom the lowest height of it. A low counter in front of the furniture counts only for something that is lower than its top.
   */
  besideAt: (left: number, right: number, depth: number, bottom?: number) => number
}

/** The space over the platform of the lift, which carries a thing up at its full size. */
export interface LiftSpace {
  /** The middle of the platform. */
  x: number
  back: number
  front: number
  width: number
  bottom: number
  top: number
  platform: Platform
}

/** The platform of the lift. The thing on it has its foot at this height. */
export interface Platform {
  readonly level: number
  /** The side of the thing that the reader sees, see `LiftPlace`. */
  readonly shows: 'cover' | 'edge'
  /** The platform left the lower end of its way. */
  readonly isRising: boolean
  readonly isUp: boolean
}

/**
 * What a book must wait for before a part of its way: `column` is a book that passes in front of this one, `side` is a book
 * in a lane behind the one of this book, `gap` is the free space on the board, `crate` is the free space in the crate,
 * `lift` is the start of the platform, `stack` is the air under the items that lie on this one, `trap` is an open trapdoor under the book, `strip` is the end of the way of the paper behind the crated books, `still` is the end of the travel of the shelves, and `way` is a book from a
 * lane further in front that already goes into its gap. `deck` is the trolley at its place.
 * No wait has a time limit. `ItemField.canArrange` lets an action start only when each of its waits ends.
 */
export type Gate = 'column' | 'side' | 'gap' | 'stack' | 'crate' | 'trap' | 'strip' | 'lift' | 'still' | 'way' | 'deck'

/** Tells a flying book whether its way is free. */
export type IsOpen = (actor: Actor, gate: Gate) => boolean

/**
 * One straight part of a way. `lane` comes straight to the front, `front` goes in front of the gap, and `in` goes straight
 * into it. `over`, `back`, and `fall` are the way into the crate, `lift` is the way out of it, and `plunge` is the fall through its trapdoor. `rise`, `forth`, and
 * `across` are the way from a drawer to the front of the gap, `raise` is the way up on the platform of the lift, and `carry`, `above`, and `down` are the way back into it. `before` goes in front of the
 * place on the trolley, and `stand` goes onto its deck.
 */
type LegName = 'lane' | 'front' | 'in' | 'over' | 'back' | 'fall' | 'lift' | 'away' | 'sink' | 'plunge' | 'rise' | 'raise' | 'forth' | 'across' | 'before' | 'stand'

/** The parts of the way between a drawer and a board. */
type Stage = 'platform' | 'over' | 'lane' | 'row'

/** A rectangle on the front of the furniture. */
export interface Region {
  left: number
  right: number
  bottom: number
  top: number
}

interface Leg {
  name: LegName
  seconds: number
  gate?: Gate
}

type FlightKind = 'move' | 'drop' | 'arrive' | 'leave' | 'give' | 'sink' | 'plunge' | 'emerge' | 'stand'

interface Flight {
  kind: FlightKind
  legs: Leg[]
  /** The start of the current leg, or `null` before the leg starts. */
  from: Pose | null
  time: number
  delay: number
  /** The book came to its place with a group, also when it is a book from the crate. */
  hasRidden?: true
}

export interface RunningShuffle extends Shuffle {
  /** The first lane for a single book in front of this group. */
  lanes: number
  /** The time since the start, in seconds. */
  time: number
  order: number
}

/** The way of a book that changes its place together with other books. */
export interface Ride {
  shuffle: RunningShuffle
  track: Track
  from: Pose
  to: Pose
  /** The book goes to a board that isn't visible. */
  isDeparting: boolean
  /** The crate is below the opening of the furniture, so this way starts outside of it. */
  isFromCrate: boolean
}

const RADIANS = Math.PI / 180
/** The yaw of a book in the hand: the reader sees a part of its cover. */
const HAND_YAW = -24 * RADIANS
const THICKEST_BOOK_MM = 80
/** How far the end of an item in the hand comes to the front, at most. */
const HAND_TURN_MM = THICKEST_BOOK_MM * Math.sin(-HAND_YAW)
/** The turn of a book that a hand carries from the lift. The reader sees its cover, as on an index card. */
const CARRY_YAW = -80 * RADIANS
/** On the platform of the lift, the cover looks straight to the reader. */
const LIFT_YAW = -90 * RADIANS
/** A thing goes forward over the counter first, and it turns to the hand when it is in front of the flaps. */
const TURN_SHARE = 0.55
/** A can stands in a groove of the platform. The lane of a reading wheel is far away, so the can must be over the edge of the groove early on its way. */
const OVER_SHARE = 0.25
/** The parts of `motion.emerge` for the way from the lift to a board. */
const FROM_LIFT = { forth: 0.18, across: 0.38, in: 0.24 }
/**
 * The mean speed of the way to the lane in front of the reading wheel is at most this many millimeters in a second.
 */
const FORTH_SPEED = 850
/** A book this far over the edge of the counter is out of the lift. */
const OVER_MM = 14
/** A book this far out of its row is on its way. A book under the pointer is less far out. */
export const OUT_MM = 12
/** The last millimeters on a board are a fall, when the board above leaves space for it. */
const FALL_MM = 4
/** The depth of a lane for a single book. A book in the hand swings, so it needs more than its own width. */
export const LANE_MM = tokens['size.board-depth'] + 2
/** The first lane with all its items in front of a depth, see `Ground.clearAt`. */
export const firstLane = (clear: number) => Math.max(1, Math.ceil((clear - FRONT_MM) / LANE_MM))
/** A spring brings a book this near to its lane very soon, and it takes long for the rest. */
const NEAR_LANE_MM = 6
/** A book in the hand can swing this far in front of its lane. */
const SWING_MM = 40
/** The swing in the hand brings the lowest corner of an item so far below its foot. */
const SAG_MM = 14
/** A book that leaves the library goes this much further to the front. */
export const AWAY_MM = 160
/** The hand can swing a book this much out of its lane. */
const LANE_SLACK_MM = 10
/** A head that swings back could touch a book in the lane behind. */
const MAX_TIP_BACK = -3 * RADIANS
/** A book that falls through the trapdoor is out of sight below the shaft after this way, in addition to its own height. */
const PLUNGE_MM = 380
/** A little slower than in the air, so an eye can follow it. In millimeters for each square second. */
const PLUNGE_SPEED = 7000
/** The parts of a way in which an item goes up out of its groove at the start, and down into it at the end. */
const UP_SHARE = 0.35
const DOWN_SHARE = 0.84
/** A spring needs long for the last part of its way. */
const NEARLY_UP_MM = 0.4
const DRAWER_LEGS: ReadonlySet<LegName> = new Set(['rise', 'raise', 'forth', 'across'])
/** An open string lies in front of the books on the deck of the trolley, so a book goes up before it comes out. */
const DECK_RISE_MM = 7
/** Above the upper edge of each window. */
const ABOVE_ROOM_MM = 1300
const LIFT_SECONDS = 0.26
/** A fast hand is far away when the item comes out of its row. The item follows it with this speed at most, in millimeters in a second, until it is so near. */
const CATCH_UP = { most: 2600, faster: 11_000, near: 30 }
/** An item goes back over the crate, and then it sinks into it. The eye must be able to follow both. */
const OVER_CRATE_SECONDS = 0.45
const INTO_CRATE_SECONDS = 0.45
const FADE = { duration: tokens['motion.fade'] / 500, bounce: 0 }

/** An item near the view, with its motions. */
export class Actor {
  place: Place
  readonly kind: ItemKind
  /** `deck` is a waiting book on the porter's trolley. It has no place in the room yet. */
  mode: 'shelf' | 'hand' | 'flight' | 'crate' | 'deck' = 'shelf'
  readonly pose = createPose()
  readonly tip: Spring
  readonly pull: Spring
  readonly lean: Spring
  readonly x: Spring
  /** How fast the item can follow the hand after it came out of its row, or `null` when it has reached the hand. */
  private catchUp: number | null = null
  readonly handX: Spring
  readonly handY: Spring
  readonly handZ: Spring
  readonly handYaw: Spring
  readonly handLean: Spring
  readonly handTip: Spring
  /** The cell of the cover texture that the sides show: a picture or a drawn title. It is `null` only until the title is drawn, see `ItemField.print`. */
  picture: string | null = null
  /** How much of the text on the spine is visible. */
  readonly text: Spring
  /** The swing of the ribbon that shows the status. */
  readonly cloth: RibbonSwing
  /** The ribbon of a lying book: how far the book below it in its stack stands out to the reader. Of another one: how far the ribbon is pulled in. */
  readonly overhang: Spring
  /** The way from its foot down to its board. */
  aboveBoard = 0
  /** The height of the foot over its usual place on the board: in a stack, in the air over a groove, or under the pointer. */
  readonly level: Spring
  readonly weight: number
  /** The flight starts or ends on a board outside of the view, so the furniture cuts the book on its whole way. */
  isCut = false
  /** The furniture that cuts it. */
  cutArea: Area = 'bookcase'
  /** The reader has the book in front of them, so its place is empty. */
  isAway = false
  hasFocus = false
  /** The book is one of many that arrive together, so it makes no sound. */
  isSilent = false
  /** The book lands after the books that leave the library in the same change. Until then it is in front of their lanes. */
  isLast = false
  /** The book came out of a drawer and isn't on its board yet. */
  hasEmerged = false
  /** What the graphics card draws of it. */
  drawn: readonly DrawnPart[] = []
  rest: number
  /** A book in front of the shelf has its own lane. The first lane is for the books that change their places together. */
  lane = 1
  /** A higher book that leans over this one leaves less space for a tip. */
  tipLimit = Infinity
  /** The time of the book in the crate is over before it is in it. */
  mustSink = false
  /** The crate is emptied while the book is on its way into it. The book comes into the crate first, because the way through the floor starts there. */
  mustPlunge = false
  /** The book stays in the crate until the user takes it out or lets it fall. */
  isKept = false
  /** The left end of the foot in the crate, and the way of the book up or down from there, along its own side. */
  readonly standX: Spring
  readonly standY: Spring
  /** The hand takes the book out of the crate, and its foot isn't over the edge yet. */
  private isRising = false
  /** The book left the crate with the hand or by itself, and it is still between the other books there. */
  private isOverCrateYet = false
  /** A later action waits for an earlier one. */
  order = 0
  private measured: { book: Place['book']; area: Area; size: ItemSize }
  /** The thickness of an item that folds or unfolds in the air, because its next place is less wide or wider. */
  private readonly fold: Spring
  /** An item that folds keeps its wide print until it is as narrow as the new one. */
  private widePrint: Place['book'] | null = null
  /** The numbers on the graphics card are for another print. */
  hasNewPrint = false
  /** The numbers on the graphics card are for another thickness. */
  hasNewSize = false
  /** The position on the last board. */
  private stood: Position = 'standing'
  /** The hand lifts the item out of its groove: the height of the board, with its groove. */
  private seat: number | null = null
  /** The way up out of the groove, for the flight that starts on a board. */
  private unseat = 0
  /** The hand holds the item at its middle, also after it turned. */
  private gripShift = 0
  private readonly space: number
  private readonly ground: Ground
  private flight: Flight | null = null
  private ride: Ride | null = null
  private before = { x: 0, lean: 0 }
  private readonly goal = createPose()
  private readonly stop = createPose()
  private crateTop = 0
  /** The lift that brought the book. */
  private lift: LiftSpace | null = null
  /** The place in the crate. */
  private readonly crate = createPose()
  /** The place on the deck of the trolley while the trolley stands in front of the bookcase. */
  private readonly deck = createPose()
  /** How far the trolley is from there. */
  private deckShift = 0
  /** The depth of the front of the deck, and `null` when no part of the book is over the deck. */
  private deckFront: number | null = null
  private deckFrontAtEnd = 0

  /** @param space the height between two boards */
  constructor(kind: ItemKind, place: Place, ground: Ground, space: number) {
    const weight = kind.weightOf(place.book)
    const effect = tokens['motion.weight']
    const spring = (value: number, precision: number, name: 'motion.pull' | 'motion.settle' | 'motion.swing' | 'motion.follow') =>
      new Spring(value, precision, tokens[name], weight, effect)
    this.kind = kind
    this.place = place
    this.weight = weight
    this.rest = -kind.restOf(place.book)
    this.measured = { book: place.book, area: place.area, size: kind.sizeOf(place.book) }
    this.fold = new Spring(this.measured.size.thickness, 0.1, tokens['motion.settle'])
    this.space = space
    this.ground = ground
    this.tip = spring(0, 0.002, 'motion.pull')
    this.pull = spring(this.rest, 0.2, 'motion.pull')
    this.lean = spring(place.placed.leanDegrees * RADIANS, 0.0007, 'motion.swing')
    this.x = spring(place.x, 0.08, 'motion.settle')
    this.handX = spring(place.x, 0.1, 'motion.follow')
    this.handY = spring(0, 0.1, 'motion.follow')
    this.handZ = spring(0, 0.2, 'motion.pull')
    this.handYaw = spring(0, 0.001, 'motion.settle')
    this.handLean = spring(0, 0.0007, 'motion.swing')
    this.handTip = spring(0, 0.002, 'motion.swing')
    this.standX = new Spring(0, 0.05, tokens['motion.shelf'])
    this.standY = new Spring(0, 0.05, tokens['motion.shelf'])
    this.text = new Spring(0, 0.01, FADE)
    this.cloth = new RibbonSwing(tokens['motion.ribbon'], kind.ribbon?.chancesOf(place.book) ?? [0, 0])
    this.overhang = new Spring(0, 0.05, tokens['motion.settle'])
    this.level = new Spring(0, 0.05, tokens['motion.shelf'])
    this.settle()
  }

  get size(): ItemSize {
    const { book, area } = this.place
    // The record of an item can change while it is on its board.
    if (this.measured.book !== book) {
      const size = this.kind.sizeOf(book)
      // An item of the crate gets another size only when it leaves the crate, so it unfolds on its way. An item that goes to another piece of furniture
      // is still between its neighbors.
      if (this.mode !== 'shelf' || this.measured.area !== area) this.fold.aim(size.thickness)
      else this.fold.jump(size.thickness)
      this.widePrint = size.thickness < this.fold.value ? (this.widePrint ?? this.measured.book) : null
      this.measured = { book, area, size: { ...size, thickness: this.fold.value } }
    }
    return this.measured.size
  }

  /** The item with the print that it shows now. */
  get printed(): Place['book'] {
    const { isFolding, widePrint, place: { book } } = this
    return isFolding && widePrint ? widePrint : book
  }

  private endWidePrint() {
    if (!this.widePrint || this.isFolding) return
    this.widePrint = null
    this.hasNewPrint = true
  }

  private get isFolding(): boolean {
    return this.size.thickness !== this.fold.target
  }

  /** Between other items, there is no space for a wider one, and a narrower one would leave a hole. So it folds and unfolds only in front of them. */
  private stepFold(seconds: number): boolean {
    if (!this.isFolding) return false
    if (this.isClear && !this.isRising && !this.isOverCrateYet && !this.isAtCrate) {
      const before = this.fold.value
      this.fold.step(seconds)
      // Beside a wheel, a wide item unfolds only as far as it goes away from it.
      if (this.fold.value > before && this.besideFurniture(this.pose.x + this.fold.value - before, this.pose.y, Math.abs(this.pose.yaw)) > 0) this.fold.hold(before, 0)
      this.measured = { ...this.measured, size: { ...this.measured.size, thickness: this.fold.value } }
      this.hasNewSize = true
      this.endWidePrint()
    }
    return true
  }

  /** The depth of the item behind its edge. */
  get width(): number {
    return this.size.depth
  }

  /** The position that the layout gives the item now. */
  get position(): Position {
    return positionOf(this.place)
  }

  get rules(): PositionOfKind {
    return rulesOf(this.kind, this.position, this.size)
  }

  /** The position while the item is on a board, or half in it. */
  get stance(): Position {
    return this.mode === 'shelf' || this.flight?.legs[0]?.name === 'in' ? this.position : this.stood
  }

  /** The item shows its front, or it is on its way to this position or out of it. */
  get hasFront(): boolean {
    return this.position === 'face-out' || this.stood === 'face-out'
  }

  /** The way up out of its groove at the start of a flight. */
  get outLift(): number {
    return rulesOf(this.kind, this.stood, this.size).lift
  }

  /** The part of the front that the item covers now. */
  get front(): Region {
    const { pose, stance, size } = this
    if (stance !== 'standing') return frontOf(pose, size)
    return { left: pose.x, right: pose.x + size.thickness, bottom: pose.y, top: pose.y + size.height }
  }

  /** An item that lies in a stack can't come out before the ones above it are in the air. */
  private isUnderStack(isOpen: IsOpen): boolean {
    return this.stance === 'lying' && !this.isClear && !isOpen(this, 'stack')
  }

  private get ledge(): Ledge {
    return this.ground.ledgeOf(this.place)
  }

  /** The depth where the book can go to the side, in front of the furniture where it is now. */
  private get clear(): number {
    const { left, right } = this.front
    return Math.max(this.deckFront ?? 0, this.ground.clearAt(left, right))
  }

  /** Puts the book on its board at once. */
  settle() {
    this.mode = 'shelf'
    this.deckFront = null
    this.isKept = this.isRising = this.isOverCrateYet = false
    this.flight = null
    this.ride = null
    this.pose.size = 1
    this.x.jump(this.place.x)
    this.lean.jump(this.place.placed.leanDegrees * RADIANS)
    this.tip.jump(0)
    this.pull.jump(this.rest)
    this.level.jump(belowOf(this.place))
    this.stood = this.position
    this.fold.jump(this.fold.target)
    if (this.measured.size.thickness !== this.fold.value) {
      this.measured = { ...this.measured, size: { ...this.measured.size, thickness: this.fold.value } }
      this.hasNewSize = true
    }
    this.endWidePrint()
    this.seat = null
    this.unseat = this.gripShift = 0
    this.before = { x: this.x.value, lean: this.lean.value }
    this.readShelf()
    this.aboveBoard = belowOf(this.place)
    this.cloth.jumpTo(this.pose.x)
  }

  /** The board of the book has another place. */
  settleHeight() {
    this.readShelf()
  }

  private readShelf() {
    const { rules, ledge } = this
    poseAt(this.pose, this.position, rules, this.size, { x: this.x.value, y: ledge.y + rules.rise + this.level.value, front: ledge.z + this.pull.value, lean: this.lean.value, tip: this.tip.value })
  }

  /** The place of the book on its board at rest. */
  goalAt(): Pose {
    const { rules, place, ledge } = this
    return poseAt(this.goal, this.position, rules, this.size, { x: place.x, y: ledge.y + rules.rise + belowOf(place), front: ledge.z + this.rest, lean: place.placed.leanDegrees * RADIANS, tip: 0 })
  }

  /** The hand pulls the book straight out of its row, and then the book follows it. */
  take() {
    const { pose, stance, size } = this
    const isFromBoard = this.mode === 'shelf'
    const rules = rulesOf(this.kind, this.stood, size)
    const lift = this.mode === 'deck' ? DECK_RISE_MM : isFromBoard ? rules.lift : 0
    this.seat = lift > 0 ? pose.y - this.level.value : null
    if (this.seat !== null) this.level.aim(this.level.value + lift)
    // It stands up in the hand, so its left end is at another place then.
    this.gripShift = !isFromBoard ? 0 : stance === 'lying' ? -(size.height + size.thickness) / 2 : stance === 'face-out' ? (size.depth / 2) * (1 + Math.sin(this.handYawNow)) : 0
    this.isRising = this.isOverCrateYet = this.mode === 'crate'
    this.mode = 'hand'
    this.flight = null
    this.ride = null
    this.catchUp = 0
    this.handX.jump(pose.x)
    this.handY.jump(pose.y)
    this.handZ.jump(pose.z)
    this.handYaw.jump(pose.yaw)
    this.handLean.jump(pose.lean)
    this.handTip.jump(pose.tip)
    this.handLean.aim(0)
    this.handTip.aim(0)
    // A finger pulls the head of the spine first, and the foot follows.
    if (rules.hover.isTipping || !isFromBoard) this.handTip.push(tokens['motion.tip'] * RADIANS * 9)
    this.handZ.aim(this.laneZ)
    this.handYaw.aim(this.handYawNow)
  }

  /** A wide item turns less, so its far end stays in its lane. */
  private get handYawNow(): number {
    return -Math.min(-HAND_YAW, Math.asin(Math.min(1, HAND_TURN_MM / this.fold.target)))
  }

  /** How far the item turns until the end of its way out of the library. */
  get awayYaw(): number {
    return this.isGoingAway ? this.handYawNow : this.pose.yaw
  }

  /** The front of a wide item has its title, so the hand from a drawer doesn't turn it to its side. */
  private get carryYaw(): number {
    return this.fold.target > THICKEST_BOOK_MM ? this.handYawNow : CARRY_YAW
  }

  /** The depth of the spine when the book is in its lane. */
  get laneZ(): number {
    return FRONT_MM + this.lane * LANE_MM + this.width
  }

  /** The lane of the book, or the one where it still is on its way back to a nearer one. */
  get usedLane(): number {
    return Math.max(this.lane, Math.ceil((this.pose.z - this.width - FRONT_MM - SWING_MM) / LANE_MM))
  }

  /** The book is behind the depth of its lane, where the doors turn. */
  get isShortOfLane(): boolean {
    return this.pose.z < this.laneZ - Math.max(NEAR_LANE_MM, this.behindLane)
  }

  /** The lane is higher than the ones of the books that change their places now. */
  setLane(lane: number) {
    this.lane = lane
    if (this.mode === 'hand') this.handZ.aim(this.laneZ)
  }

  /** The back of the book is in front of the furniture, so the book can go to the side. */
  get isClear(): boolean {
    return this.pose.z - this.width >= this.clear - 1
  }

  /** The book is in its lane, or almost. */
  get isInLane(): boolean {
    return this.pose.z >= this.laneZ - Math.max(30, this.behindLane)
  }

  /** A thick book that shows its cover stays so far behind the front of its lane. */
  private get behindLane(): number {
    return this.isEmerging ? this.bulgeAt(this.pose.yaw) + 2 : 0
  }

  /** The largest tip that doesn't press the head against the board above or against a book that leans over this one. */
  get mostTip(): number {
    if (this.stance !== 'standing') return 0
    return Math.min(this.tipLimit, Math.max(0, Math.atan2(this.space - this.size.height - 2, this.width)))
  }

  /** Where the hand goes. */
  get handGoal(): { x: number; y: number } {
    return { x: this.handX.target, y: this.handY.target }
  }

  carryTo(x: number, y: number) {
    this.handX.aim(x + this.gripShift)
    this.handY.aim(y)
  }

  private start(kind: FlightKind, legs: Leg[], delay = 0) {
    this.unseat = this.mode === 'shelf' ? this.outLift : this.mode === 'deck' ? DECK_RISE_MM : 0
    this.seat = null
    this.mode = 'flight'
    this.isRising = this.isOverCrateYet = false
    this.isCut = false
    this.isLast = false
    this.ride = null
    // A heavy book is slower.
    const slower = 0.85 + this.weight * tokens['motion.weight'] * 0.5
    this.flight = { kind, legs: legs.map((leg) => ({ ...leg, seconds: prefersReducedMotion() ? 0 : leg.seconds * slower })), from: null, time: 0, delay }
  }

  /** The time to go across the room, in seconds. */
  private secondsTo(x: number, y: number): number {
    return Math.min(0.5, 0.12 + Math.hypot(x - this.pose.x, y - this.pose.y) / 1900)
  }

  /** The way to the lane of the book. A book that is there already needs no time. */
  private toLane(gate?: Gate): Leg[] {
    const distance = this.laneZ - this.pose.z
    return distance > 4 ? [{ name: 'lane', seconds: 0.12 + distance / 2200, ...(gate && { gate }) }] : []
  }

  /** The book got a place behind deep furniture while it was on its way to another one. It comes further out first. */
  passFurther(lane: number) {
    this.lane = lane
    const { flight } = this
    if (flight?.legs[0]?.name !== 'front') return
    flight.legs.unshift(...this.toLane())
    flight.from = null
  }

  /** Sends the book from the hand to its place. A new flight starts where the book is now. @param pace 1, or more when many books go one after the other */
  drop(pace = 1) {
    this.mustSink = this.mustPlunge = this.isKept = false
    const isFromCrate = this.isOverCrateYet
    const goal = this.goalAt()
    this.start('drop', [
      ...(this.isRising ? [{ name: 'lift' as const, seconds: LIFT_SECONDS }] : []),
      ...this.toLane(),
      { name: 'front', seconds: this.secondsTo(goal.x, goal.y), gate: 'way' },
      { name: 'in', seconds: IN_SECONDS + 0.06, gate: 'gap' },
    ])
    for (const leg of this.flight?.legs ?? []) leg.seconds /= pace
    this.isOverCrateYet = isFromCrate
  }

  /**
   * The book comes from the front, for example with a new library.
   *
   * @param isLate other books are on the boards already, so it waits in its lane for its gap
   */
  arrive(delay = 0, isLate = false) {
    const goal = this.goalAt()
    Object.assign(this.pose, goal, { y: goal.y + this.rules.lift })
    this.pose.z = isLate ? this.laneZ : this.clear + this.width
    this.start('arrive', [{ name: 'in', seconds: IN_SECONDS + 0.2, ...(isLate && { gate: 'gap' as const }) }], delay)
  }

  /** The book isn't in the library anymore. */
  leave() {
    this.start('leave', [...this.toLane('column'), { name: 'away', seconds: 0.4 }])
  }

  /** The book comes up with the lift, and goes to its place. The place can change on the way. */
  emerge(lift: LiftSpace) {
    this.lift = lift
    this.hasEmerged = true
    Object.assign(this.pose, this.onPlatform(lift))
    this.start('emerge', this.wayOut('platform'))
  }

  private wayOut(stage: Stage): Leg[] {
    const part = (name: keyof typeof FROM_LIFT, gate: Gate): Leg => ({ name, seconds: (FROM_LIFT[name] * tokens['motion.emerge']) / 1000, gate })
    return [
      // The platform has its own time.
      ...(stage === 'platform' ? [{ name: 'raise' as const, seconds: 1, gate: 'lift' as const }] : []),
      ...(stage === 'platform' || stage === 'over' ? [part('forth', 'column')] : this.toLane()),
      part('across', 'still'),
      part('in', 'gap'),
    ]
  }

  /** The part of the way between the lift and a board where the book is. */
  private get stage(): Stage {
    if (this.mode !== 'flight' || this.isRiding) return this.mode === 'shelf' ? 'row' : 'lane'
    const leg = this.flight?.legs[0]
    const hasStarted = this.flight?.from != null
    if (leg?.name === 'raise') return 'platform'
    if (leg?.name === 'forth') return 'over'
    return leg?.name === 'lane' || (leg?.name === 'in' && hasStarted) ? 'row' : 'lane'
  }

  /** The width and the depth in the room while the cover looks to the reader. */
  private get turned(): readonly [number, number] {
    const [sine, cosine] = [Math.sin(-this.carryYaw), Math.cos(this.carryYaw)]
    const { thickness, depth } = this.size
    return [depth * sine + thickness * cosine, depth * cosine + thickness * sine]
  }

  /** The book stands on the platform with its back at the rest. A thing that shows its edge stands there as on its board, in the middle of the platform. */
  private onPlatform({ x, back, front, platform: { level, shows } }: LiftSpace): Partial<Pose> {
    const flat = { x: x - this.acrossPlatform / 2, tip: 0, lean: 0, size: 1 }
    if (shows === 'cover') return { ...flat, y: level, z: back, yaw: LIFT_YAW }
    return { ...flat, y: level + rulesOf(this.kind, 'standing', this.size).rise, z: (back + front + this.width) / 2, yaw: 0 }
  }

  private get acrossPlatform(): number {
    return this.lift?.platform.shows === 'edge' ? this.size.thickness : this.width
  }

  /** A turned book is less deep, but its front board is in front of its spine. The spine stays this far behind the front of the lane, and the book stays in the lane. */
  private bulgeAt(yaw: number): number {
    return Math.min(this.size.thickness * Math.sin(Math.abs(yaw)), this.width * (1 - Math.cos(yaw)))
  }

  /** Moves the pose. The book stays in its lane in each part of its turn. */
  private mixTurned(from: Pose, stop: Pose, share: number, turn = share) {
    const { pose } = this
    mixPose(pose, from, stop, share, turn)
    const [first, last] = [from.z + this.bulgeAt(from.yaw), stop.z + this.bulgeAt(stop.yaw)]
    pose.z = first + (last - first) * share - this.bulgeAt(pose.yaw)
  }

  /** The book is in its lane in front of the lift. */
  private beforeLift(lift: LiftSpace): Partial<Pose> {
    return { x: lift.x - this.turned[0] / 2, y: lift.top + OVER_MM, z: this.laneZ - this.bulgeAt(this.carryYaw), tip: 0, lean: 0, yaw: this.carryYaw, size: 1 }
  }

  get isEmerging(): boolean {
    return this.flight?.kind === 'emerge'
  }

  /** The new book goes to its board, so the board must stay. Before that, it waits for the end of the travel. */
  get isGoingAcross(): boolean {
    const leg = this.flight?.legs[0]
    return this.isEmerging && (leg?.name === 'in' || (leg?.name === 'across' && this.flight?.from !== null))
  }

  /** The book is in the air in front of the furniture. */
  get isCarried(): boolean {
    return this.isEmerging && this.pose.z > 0
  }

  /** The book didn't come up yet, so it is in the way of nothing. */
  get isInside(): boolean {
    return this.isEmerging && this.stage === 'platform' && this.flight?.from === null
  }

  /** The book is on the platform of the lift, or between its flaps. No other book can be there. */
  get isOnLift(): boolean {
    return this.isEmerging && (this.stage === 'platform' || this.stage === 'over')
  }

  /** The space over the lift that the book needs on its way out. */
  get liftRegion(): Region | null {
    const { lift } = this
    if (!lift) return null
    const across = this.acrossPlatform
    return { left: lift.x - across / 2, right: lift.x + across / 2, bottom: lift.bottom, top: lift.top + OVER_MM + this.size.height }
  }

  /** The book goes to its new place together with other ones. */
  join(ride: Ride) {
    const isBack = this.isAtCrate
    this.mustSink = this.mustPlunge = this.isKept = false
    this.start(isBack ? 'drop' : 'move', isBack ? [{ name: 'lift', seconds: LIFT_SECONDS }] : [])
    this.ride = ride
    this.isOverCrateYet = isBack
  }

  /** Where a book from the crate starts its way to the shelf. */
  get liftPose(): Pose {
    return { ...this.crate, ...this.overCrate(Math.max(this.pose.y, this.overRim)) }
  }

  /** The book comes out of the crate, before it goes on together with other books. */
  get isLifting(): boolean {
    return this.flight?.legs[0]?.name === 'lift'
  }

  /** The book goes back to the shelves, and it isn't in front of the crate yet. */
  get isLeavingCrate(): boolean {
    return this.ride !== null && this.flight?.kind === 'drop' && !this.isClear
  }

  /** The depth where the book passes the other ones of its group. */
  get rideZ(): number {
    const { ride } = this
    return ride ? Math.max(ride.track.lane, ride.track.frontAt === Infinity ? 0 : ride.track.front) : 0
  }

  /** The book goes from the hand into the crate. @param top the height of its upper edge */
  give(pose: Pose, top: number) {
    Object.assign(this.crate, pose)
    this.crateTop = top
    this.start('give', [
      ...(this.isOverCrateYet ? [] : [...this.toLane(), { name: 'over' as const, seconds: this.secondsTo(pose.x, top) }]),
      // A book that is still between the other ones goes back the way it came.
      ...(this.isRising ? [] : [{ name: 'back' as const, seconds: OVER_CRATE_SECONDS, ...(this.isOverCrateYet ? {} : { gate: 'crate' as const }) }]),
      { name: 'fall', seconds: INTO_CRATE_SECONDS },
    ])
  }

  /** The book comes into the crate from above the room, for example from another device. */
  comeToCrate(pose: Pose, top: number) {
    Object.assign(this.crate, pose)
    this.crateTop = top
    // Books that come together slide along each other.
    Object.assign(this.pose, pose, this.overCrate(ABOVE_ROOM_MM), { z: this.laneZ })
    this.start('give', [{ name: 'over', seconds: 0.7 }, { name: 'back', seconds: OVER_CRATE_SECONDS, gate: 'crate' }, { name: 'fall', seconds: INTO_CRATE_SECONDS }])
  }

  /** The books in the crate stand closer together, or make room. Call it only when `canShift` is true. @param x the left end of the foot */
  shiftInCrate(x: number) {
    if (this.crate.x === x) return
    this.crate.x = x
    if (this.mode === 'crate') {
      this.standX.aim(x)
      return
    }
    const leg = this.flight?.legs[0]
    if (!this.flight || this.flight.kind !== 'give') return
    if (leg?.name === 'back') this.flight.legs.unshift({ name: 'over', seconds: 0.2 })
    else if (leg?.name === 'over' && this.flight.from) {
      this.flight.from = { ...this.pose }
      this.flight.time = 0
    }
  }

  /** The other books in the crate must stay until this one is in it or out of it. */
  get isBetweenCrated(): boolean {
    return (this.mode === 'flight' && this.isAtCrate) || ((this.mode === 'hand' || this.mode === 'flight') && this.isOverCrateYet)
  }

  /** The board under the book opens, and it falls into the dark. */
  plunge(delay: number) {
    this.mustPlunge = false
    const way = this.size.height + PLUNGE_MM
    this.start('plunge', [{ name: 'plunge', seconds: Math.sqrt((2 * way) / PLUNGE_SPEED), gate: 'trap' }], delay)
  }

  /** The book waits for the trapdoor, and the ones before it have started. */
  get isReleased(): boolean {
    return this.isPlunging && (this.flight?.delay ?? 0) <= 0
  }

  get isPlunging(): boolean {
    return this.flight?.kind === 'plunge'
  }

  private readStand() {
    const { pose, crate } = this
    Object.assign(pose, crate, { x: this.standX.value - this.standY.value * Math.tan(crate.lean), y: crate.y + this.standY.value })
  }

  /** The book is in the crate already. */
  stand(pose: Pose, top: number) {
    this.crateTop = top
    Object.assign(this.crate, pose)
    Object.assign(this.pose, pose)
    this.comeToRestInCrate()
  }

  private comeToRestInCrate() {
    this.mode = 'crate'
    this.stood = 'standing'
    this.flight = null
    this.standX.jump(this.crate.x)
    this.standY.jump(0)
  }

  /** The book has no place in the room any more, so it goes back to the trolley. */
  returnToDeck(pose: Pose, front: number) {
    Object.assign(this.deck, pose)
    this.deckShift = 0
    this.start('stand', [...this.toLane(this.mode === 'shelf' ? 'column' : undefined), { name: 'before', seconds: this.secondsTo(pose.x, pose.y), gate: 'way' }, { name: 'stand', seconds: IN_SECONDS + 0.06, gate: 'deck' }])
    this.deckFrontAtEnd = front
  }

  /** The book goes back to the trolley. */
  get isGoingToDeck(): boolean {
    return this.flight?.kind === 'stand'
  }

  /** The book is on the deck, or a part of it is still over it. The trolley must stay. */
  get isAtDeck(): boolean {
    return this.mode === 'deck' || this.deckFront !== null
  }

  /** The book waits on the trolley. @param shift how far the trolley is from its place @param front the depth of the front of the deck */
  standOnDeck(pose: Pose, shift: number, front: number) {
    Object.assign(this.deck, pose)
    this.deckFront = front
    this.mode = 'deck'
    this.stood = 'standing'
    this.flight = null
    this.standY.jump(0)
    this.rollTo(shift)
  }

  /** The trolley moves with the book. */
  rollTo(shift: number) {
    this.deckShift = shift
    this.readDeck()
  }

  private readDeck() {
    Object.assign(this.pose, this.deck, { x: this.deck.x + this.deckShift, y: this.deck.y + this.standY.value })
  }

  sink(isFast = false) {
    if (this.mode !== 'crate') {
      this.mustSink = true
      return
    }
    this.mustSink = false
    this.start('sink', [{ name: 'sink', seconds: (tokens['motion.sink'] / 1000) * (isFast ? 0.4 : 1), gate: 'strip' }])
  }

  /** The shelves travel, and a book on its way to them or from them goes with them. */
  travelWith({ y, z }: Ledge) {
    const name = this.flight?.legs[0]?.name
    // The drawers don't travel, and the way across goes to the place where the board is now.
    if (this.mode === 'flight' && !this.ride && name && DRAWER_LEGS.has(name)) return
    if (this.isAtDeck) return
    // A book that leaves its board and is out of the row doesn't come back.
    if (this.isLeaving && this.isClear) return
    // The hand can't pull a book out of its row while the board moves away under it.
    if (this.mode === 'hand' && !this.isClear && !this.isOverCrateYet) {
      this.pose.y += y
      this.pose.z += z
      this.handY.value += y
      this.handZ.value += z
      if (this.seat !== null) this.seat += y
    }
    if (this.mode !== 'flight' || this.isGiven || this.isLifting) return
    for (const pose of [this.pose, this.flight?.from, this.ride?.from, this.ride?.to]) {
      if (!pose) continue
      pose.y += y
      pose.z += z
    }
  }

  /** The book is in the front of the shelf or on its way there, together with other books. */
  get isRiding(): boolean {
    return this.ride !== null
  }

  /** The book changes its place with a group, up to its landing. */
  get isInGroup(): boolean {
    return this.isRiding || this.flight?.kind === 'move' || this.flight?.hasRidden === true
  }

  /** A book from the hand, from the crate, or from a drawer that isn't on its board yet. */
  get isDropping(): boolean {
    return this.flight?.kind === 'drop' || this.isEmerging
  }

  /** The lane belongs to this book. Before that, the book waits in its row or in the drawer, and it leaves the lane when it is over the drawer again. */
  get hasLane(): boolean {
    const { flight } = this
    const leg = flight?.legs[0]
    if (!flight || !leg) return true
    if (leg.gate === 'column') return flight.from !== null
    return !this.isOnLift
  }

  /** A given book is still on its way to the crate, in front of the shelves. */
  get isPassing(): boolean {
    const name = this.flight?.legs[0]?.name
    return name === 'lane' || name === 'over'
  }

  /** The book must come out of its row, but it isn't out yet. */
  get isBehind(): boolean {
    return !this.isClear && !this.isAtDeck && (this.mode === 'hand' || this.flight?.legs[0]?.name === 'lane' || this.flight?.legs[0]?.name === 'forth')
  }

  /** The book came to the library while the other ones were there. */
  get isArriving(): boolean {
    return this.flight?.kind === 'arrive'
  }

  /** The book isn't in the library anymore. It goes to the front and away. */
  get isGoingAway(): boolean {
    return this.flight?.kind === 'leave'
  }

  /** The book goes straight into its gap. */
  /** The book is in front of its gap, or it goes in. */
  get isAtGap(): boolean {
    return this.mode === 'flight' && !this.isRiding && this.flight?.legs[0]?.name === 'in'
  }

  get isGoingIn(): boolean {
    return this.flight?.legs[0]?.name === 'in' && this.flight.from !== null
  }

  /** The book goes down into the crate, is in it, or comes out. */
  get isAtCrate(): boolean {
    const leg = this.flight?.legs[0]
    if (leg?.name === 'back') return this.flight?.from !== null
    return this.mode === 'crate' || leg?.name === 'fall' || leg?.name === 'sink' || leg?.name === 'plunge' || leg?.name === 'lift'
  }

  /** The book left the lanes: it is over the crate or in it, or it is almost in its gap. */
  get isBehindLanes(): boolean {
    return (this.isAtCrate || this.isGoingIn || (this.isGoingToDeck && this.deckFront !== null)) && this.pose.z < FRONT_MM + firstLane(this.clear) * LANE_MM
  }

  /** The book is on its way from the crate to a board, together with other ones. */
  get isBackFromCrate(): boolean {
    return this.ride?.isFromCrate === true
  }

  /** Where the way of the book ends: the left end of its foot, seen from the front. */
  get end(): { x: number; y: number } {
    if (this.ride) return this.ride.to
    if (this.isGoingToDeck) return this.deck
    return this.isGiven ? this.crate : this.goal
  }

  /** What the book does now, for the tests. */
  get phase(): string {
    const { flight, ride } = this
    if (this.mode !== 'flight') return this.mode === 'hand' ? `hand ${String(this.lane)} ${this.pose.z.toFixed(0)}` : this.mode
    return ride ? `move ${ride.shuffle.time.toFixed(2)}` : `${flight?.kind ?? ''} ${flight?.legs[0]?.name ?? ''}${flight?.from ? '' : ' waits'}`
  }

  /** The place in the crate. */
  get cratePose(): Readonly<Pose> {
    return this.crate
  }

  /** The book is on its way into the crate, in it, or on its way down. */
  get isGiven(): boolean {
    return this.mode === 'crate' || this.flight?.kind === 'give' || this.flight?.kind === 'sink' || this.flight?.kind === 'plunge'
  }

  /** The book goes down in the crate and is gone then. */
  get isGoingDown(): boolean {
    return this.flight?.kind === 'sink' || this.flight?.kind === 'plunge'
  }

  get isSinking(): boolean {
    return this.flight?.kind === 'sink' || this.mustSink
  }

  /** The book stays on its board: it only tips, swings, or gets its text. */
  get isMotionSmall(): boolean {
    return this.mode === 'shelf' && this.x.isAtRest
  }

  /** The books beside this one stopped it before its place on the board. */
  get isHeldBack(): boolean {
    return this.mode === 'shelf' && !(this.x.isAtRest && this.lean.isAtRest)
  }

  get isLeaving(): boolean {
    return this.flight?.kind === 'leave' || this.isGiven || this.isGoingToDeck
  }

  /**
   * Moves the book for one frame.
   *
   * @param isOpen tells whether the way of a flying book is free
   * @returns `rest` when nothing moves, and `landed` for the frame in which a book comes to its board, and `stood` for the one in which it comes to the trolley
   */
  step(seconds: number, isOpen: IsOpen): 'moving' | 'rest' | 'landed' | 'given' | 'stood' | 'gone' {
    if (this.mode === 'flight' && this.pose.z - this.width >= BEFORE_CRATE_MM) this.isOverCrateYet = false
    if (this.deckFront !== null && this.mode !== 'deck' && !(this.isGoingToDeck && this.flight?.legs[0]?.name === 'stand') && this.pose.z - this.width >= this.deckFront) this.deckFront = null
    let isMoving = this.text.step(seconds)
    isMoving = this.stepFold(seconds) || isMoving
    let hasLanded = false
    if (this.mode === 'shelf') {
      this.before = { x: this.x.value, lean: this.lean.value }
      const isTipping = this.tip.step(seconds)
      const isPulled = this.pull.step(seconds)
      const isLeaning = this.lean.step(seconds)
      const isSliding = this.x.step(seconds)
      const isGoingUp = this.level.step(seconds)
      // The spring swings a little further than the boards above and below allow.
      if (this.tip.value > this.mostTip) this.tip.hold(this.mostTip, 0)
      else if (this.tip.value < 0) this.tip.hold(0, 0)
      this.readShelf()
      isMoving ||= isTipping || isPulled || isLeaning || isSliding || isGoingUp
    } else if (this.mode === 'crate' && this.isKept) {
      const isSliding = this.standX.step(seconds)
      const isRisingOrSinking = this.standY.step(seconds)
      this.readStand()
      isMoving ||= isSliding || isRisingOrSinking
    } else if (this.mode === 'deck') {
      isMoving = this.standY.step(seconds) || isMoving
      this.readDeck()
    } else if (this.mode === 'hand') isMoving = this.stepHand(seconds, isOpen) || isMoving
    else if (this.mode === 'flight') {
      const state = this.stepFlight(seconds, isOpen)
      const kind = this.flight?.kind
      if (state === 'over') {
        if (kind === 'leave' || kind === 'sink' || kind === 'plunge') return 'gone'
        if (kind === 'stand') {
          this.standOnDeck({ ...this.deck }, this.deckShift, this.deckFrontAtEnd)
          return 'stood'
        }
        if (kind === 'give') {
          this.comeToRestInCrate()
          return 'given'
        }
        hasLanded = kind === 'drop' || kind === 'arrive' || kind === 'emerge'
        this.settle()
      }
      isMoving = true
    }
    this.aboveBoard = Math.max(0, Math.min(MOST_ABOVE_MM, this.pose.y - this.ledge.y - this.rules.rise))
    const isSwinging = this.stepCloth(seconds)
    if (hasLanded) return 'landed'
    return isMoving || isSwinging ? 'moving' : 'rest'
  }

  /** The next motion starts where the book is now. With calm motion, the last step was a jump. */
  rememberPlace() {
    this.before = { x: this.x.value, lean: this.lean.value }
  }

  /** The book in its row, for the check of the space beside it. The head of a tipped book comes up at its back. */
  get rowBook(): RowBook {
    const { pose, stance, size: { thickness, height, depth } } = this
    if (stance !== 'standing') return this.rowBlock
    const reach = height + depth * Math.max(0, Math.sin(pose.tip))
    if (this.mode === 'shelf') return { ...this.before, wantedX: this.x.value, wantedLean: this.lean.value, thickness, height: reach, isFixed: false }
    const { lean } = pose
    const x = pose.x - standing(lean, thickness).x
    return { x, lean, wantedX: x, wantedLean: lean, thickness, height: reach, isFixed: true }
  }

  /** An item that lies or shows its front is an upright block in its row. */
  private get rowBlock(): RowBook {
    const { pose, stance, size: { thickness, height, depth } } = this
    const width = rulesOf(this.kind, stance, this.size).widthOf(this.size)
    const isLying = stance === 'lying'
    const isFixed = this.mode !== 'shelf'
    const x = isFixed ? pose.x - (isLying ? height : (width - depth) / 2) : this.before.x
    return { x, lean: 0, wantedX: isFixed ? x : this.x.value, wantedLean: 0, thickness: width, height: isLying ? thickness : height, isFixed }
  }

  /** The space that the item needs on its board at the end of its way. */
  get wantedSpace(): { x: number; lean: number; thickness: number; height: number } {
    const { width, height } = spaceOf(this.kind, this.place)
    return { x: this.place.x, lean: this.place.placed.leanDegrees * RADIANS, thickness: width, height }
  }

  /** The books beside this one leave only this space. */
  fit({ x, lean }: RowBook, seconds: number) {
    if (seconds > 0) {
      if (x !== this.x.value) this.x.hold(x, (x - this.before.x) / seconds)
      if (lean !== this.lean.value) this.lean.hold(lean, (lean - this.before.lean) / seconds)
    }
    this.readShelf()
  }

  /** The item goes to the hand across the room. */
  private followHand(seconds: number): boolean {
    const { handX, handY } = this
    const [x, y] = [handX.value, handY.value]
    const isMoving = [handX.step(seconds), handY.step(seconds)].includes(true)
    if (this.catchUp === null || prefersReducedMotion()) return isMoving
    this.catchUp = Math.min(CATCH_UP.most, this.catchUp + CATCH_UP.faster * seconds)
    const way = Math.hypot(handX.value - x, handY.value - y)
    const share = way > this.catchUp * seconds ? (this.catchUp * seconds) / way : 1
    if (share < 1) for (const [spring, from] of [[handX, x], [handY, y]] as const) spring.hold(from + (spring.value - from) * share, spring.velocity * share)
    if (Math.hypot(handX.target - handX.value, handY.target - handY.value) < CATCH_UP.near) this.catchUp = null
    return isMoving || share < 1
  }

  private stepHand(seconds: number, isOpen: IsOpen): boolean {
    const { pose } = this
    if (this.isRising) {
      // A thing in the crate leans, so its right side is lower than its foot.
      const over = this.crateTop - this.crate.y + this.size.thickness * Math.max(0, -Math.sin(this.pose.lean))
      this.standY.aim(over + 12)
      this.standY.step(seconds)
      this.readStand()
      if (this.standY.value < over) return true
      this.isRising = false
      this.handX.hold(pose.x, 0)
      this.handY.hold(pose.y, 0)
      return true
    }
    // The items above it go up first, and then it leaves its groove.
    if (this.isUnderStack(isOpen)) return true
    if (this.seat !== null) {
      this.level.step(seconds)
      pose.y = this.seat + this.level.value
      this.handY.hold(pose.y, 0)
      if (this.level.value < this.level.target - NEARLY_UP_MM) return true
      this.seat = null
    }
    // The hand can go in front of the crate at once.
    const wasClear = this.pose.z - this.width >= Math.max(BEFORE_CRATE_MM, this.clear - 1) && (this.isInLane || isOpen(this, 'side'))
    // The next lane belongs to another book, and the slip of paper is in front of the last one. A book on its way back to a nearer lane is still farther out.
    const most = Math.max(this.handZ.value, this.laneZ + LANE_SLACK_MM)
    let isMoving = this.handZ.step(seconds)
    if (this.handZ.value > most) this.handZ.hold(most, 0)
    isMoving = this.handTip.step(seconds) || isMoving
    if (wasClear) this.isOverCrateYet = false
    // In its row, the book can only come straight out.
    if (wasClear) {
      if (!isOpen(this, 'way')) {
        for (const spring of [this.handX, this.handY]) spring.hold(spring.value, 0)
        isMoving = true
      } else {
        isMoving = this.followHand(seconds) || isMoving
        // Over a low counter, the hand can't go down, and beside it, the hand can't go over it.
        if (this.handY.value < pose.y && this.isStoppedAt(pose.x, this.handY.value)) {
          this.handY.hold(pose.y, 0)
          isMoving = true
        }
        if (this.isStoppedAt(this.handX.value, this.handY.value)) {
          this.handX.hold(pose.x, 0)
          isMoving = true
        }
      }
      isMoving = this.turnInHand(seconds) || isMoving
      isMoving = this.handLean.step(seconds) || isMoving
    }
    else {
      this.handTip.value = Math.max(0, Math.min(this.mostTip, this.handTip.value))
      isMoving = true
    }
    // The foot stays behind the hand: the book swings with its speed, and a heavy one swings less.
    const sway = tokens['motion.sway'] * RADIANS
    const limit = (value: number, least = -sway) => Math.max(least, Math.min(sway, value))
    const softness = 0.00026 * (1.3 - this.weight * 0.6)
    this.handLean.aim(limit(-this.handX.velocity * softness))
    this.handTip.aim(limit(this.handY.velocity * softness * 0.8, MAX_TIP_BACK))
    pose.x = this.handX.value
    pose.y = this.handY.value
    pose.z = this.handZ.value
    pose.yaw = this.handYaw.value
    pose.lean = this.handLean.value
    pose.tip = Math.max(MAX_TIP_BACK * 1.5, this.handTip.value)
    // The swing takes the back or the right side of the foot down, and the lowest corner stays over the floor.
    const drop = this.width * Math.max(0, -Math.sin(pose.tip)) + this.size.thickness * Math.max(0, -Math.sin(pose.lean))
    pose.y = Math.max(pose.y, tokens['size.floor'] + drop + 1)
    return isMoving
  }

  /** The furniture there comes out further than the back of the book, so the hand waits beside it until the book is in its lane. */
  private isStoppedAt(x: number, y: number): boolean {
    const turn = Math.max(Math.abs(this.pose.yaw), Math.abs(this.handYaw.target))
    const beside = this.besideFurniture(x, y, turn)
    // The way out is always free.
    return beside > 0 && beside >= this.besideFurniture(this.pose.x, this.pose.y, turn)
  }

  /** How far the book would be beside furniture that comes out further than its back. @param turn how far the book is turned to the reader */
  private besideFurniture(x: number, y: number, turn: number): number {
    const { left, right } = this.front
    // The swing of the book moves its upper end to the side, and its turn moves its back.
    const swing = this.size.height * Math.abs(Math.sin(this.pose.lean)) + this.width * Math.sin(turn)
    const way = x - this.pose.x
    return this.ground.besideAt(left + way - swing, right + way + swing, this.pose.z - this.width + 1, y - SAG_MM)
  }

  /** The book turns to the reader only where its back has the space for it. */
  private turnInHand(seconds: number): boolean {
    const before = this.handYaw.value
    const isMoving = this.handYaw.step(seconds)
    const turn = Math.abs(this.handYaw.value)
    if (turn <= Math.abs(before) || this.besideFurniture(this.handX.value, this.handY.value, turn) === 0) return isMoving
    this.handYaw.hold(before, 0)
    return false
  }

  private stepFlight(seconds: number, isOpen: IsOpen): 'moving' | 'over' {
    const { flight, ride, pose } = this
    if (!flight) return 'over'
    if (ride && !this.isLifting) {
      if (!moveOnTrack(pose, ride.from, ride.to, ride.track, ride.shuffle, ride.shuffle.time)) return 'moving'
      this.ride = null
      if (ride.isDeparting) return 'over'
      flight.hasRidden = true
      flight.legs = [{ name: 'in', seconds: ride.shuffle.time === Infinity ? 0 : IN_SECONDS, gate: 'gap' }]
    }
    flight.delay -= seconds
    if (flight.delay > 0) return 'moving'
    const [leg] = flight.legs
    if (!leg) return 'over'
    if (!flight.from) {
      if (leg.seconds > 0 && leg.gate && !isOpen(this, leg.gate)) return 'moving'
      if (leg.seconds > 0 && FOLDED_BEFORE.has(leg.name) && this.isFolding) return 'moving'
      if (leg.seconds > 0 && leg.name === 'lane' && this.isUnderStack(isOpen)) return 'moving'
      flight.from = { ...pose }
      flight.time = 0
      // The lane in front of the reading wheel is far from the lift, so the way to it takes longer.
      if (leg.name === 'forth' && leg.seconds > 0 && this.place.area === 'cart') {
        leg.seconds = Math.max(leg.seconds, (this.laneZ - pose.z) / FORTH_SPEED)
      }
    }
    flight.time += seconds
    const share = leg.seconds === 0 ? 1 : leg.name === 'raise' ? Number(this.lift?.platform.isUp !== false) : Math.min(1, flight.time / leg.seconds)
    this.moveOnLeg(leg.name, flight.from, share)
    if (share < 1) return 'moving'
    flight.legs.shift()
    flight.from = null
    return flight.legs.length === 0 && !this.ride ? 'over' : 'moving'
  }

  /** Beside a leaning book, there is no space for a fall. */
  private get fall(): number {
    if (this.rules.lift > 0) return this.rules.lift
    // The items above it are higher than this, see `StackOfKind.air`.
    if (this.position === 'lying') return FALL_MM
    return this.tipLimit < Infinity ? 0 : Math.max(0, Math.min(FALL_MM, this.space - this.size.height - 2))
  }

  /** A leaning book goes in and out along its own side, so it slides past the books beside it. */
  /** The height where an item passes the rim of the crate. An item leans there, so the far corner of a wide one is lower than its near one. */
  private get overRim(): number {
    return this.crateTop + this.fold.target * Math.sin(Math.abs(this.crate.lean))
  }

  private overCrate(y: number): { x: number; y: number } {
    return { x: this.crate.x - (y - this.crate.y) * Math.tan(this.crate.lean), y }
  }

  private moveOnLeg(name: LegName, from: Pose, share: number) {
    const { pose, stop, crate, lift } = this
    const goal = this.goalAt()
    const soft = smooth(0, 1, share)
    switch (name) {
      case 'lane':
        // The angles of the hand stay, because they need the space that the book has now.
        Object.assign(stop, from, { z: this.laneZ })
        if (this.unseat === 0) break
        // Out of its groove first, and then to the front.
        mixPose(pose, from, stop, smooth(UP_SHARE, 1, share))
        pose.y = from.y + this.unseat * smooth(0, UP_SHARE, share)
        return
      case 'front':
        Object.assign(stop, goal, { z: from.z, y: goal.y + this.fall })
        break
      case 'in':
        Object.assign(pose, goal, { z: from.z + (goal.z - from.z) * (this.rules.lift > 0 ? smooth(0, DOWN_SHARE, share) : soft), y: goal.y + (from.y - goal.y) * (1 - smooth(DOWN_SHARE, 1, share)) })
        return
      case 'before':
        Object.assign(stop, this.deck, { z: from.z, y: this.deck.y + DECK_RISE_MM })
        break
      case 'stand':
        this.deckFront = this.deckFrontAtEnd
        // First over the string, and then down.
        Object.assign(pose, this.deck, { z: from.z + (this.deck.z - from.z) * smooth(0, DOWN_SHARE, share), y: this.deck.y + (from.y - this.deck.y) * (1 - smooth(DOWN_SHARE, 1, share)) })
        return
      case 'over':
        Object.assign(stop, crate, this.overCrate(this.overRim), { z: from.z })
        break
      case 'back':
        Object.assign(stop, crate, this.overCrate(this.overRim))
        break
      case 'fall':
        mixPose(pose, from, crate, share ** 2)
        return
      case 'lift':
        Object.assign(stop, crate, this.overCrate(Math.max(from.y, this.overRim)))
        break
      case 'away':
        Object.assign(stop, from, { z: from.z + AWAY_MM, y: from.y + 30, yaw: this.handYawNow })
        break
      case 'sink':
        Object.assign(stop, crate, this.overCrate(from.y - this.size.height - 12))
        break
      case 'plunge':
        Object.assign(stop, from, { x: from.x + (this.size.height + PLUNGE_MM) * Math.tan(crate.lean), y: from.y - this.size.height - PLUNGE_MM })
        mixPose(pose, from, stop, share ** 2)
        return
      case 'across':
        Object.assign(stop, goal, { z: this.laneZ, y: goal.y + this.fall })
        this.mixTurned(from, stop, soft)
        return
      case 'raise':
        if (lift) Object.assign(pose, this.onPlatform(lift))
        return
      case 'forth':
        if (lift) Object.assign(stop, this.beforeLift(lift))
        this.mixTurned(from, stop, soft, smooth(TURN_SHARE, 1, share))
        pose.y = from.y + (stop.y - from.y) * smooth(0, OVER_SHARE, share)
        return
    }
    mixPose(pose, from, stop, soft)
  }

  /** The board or the deck below the book, for its ribbon. */
  get ribbonGround(): RibbonGround {
    if (this.mode === 'deck') return { above: this.standY.value, front: this.deckFront ?? 0 }
    const front = this.isGoingToDeck && this.flight?.legs[0]?.name === 'stand' ? this.deckFrontAtEnd : this.deckFront
    return front === null ? { above: this.aboveBoard, front: this.ledge.z } : { above: this.pose.y - this.deck.y, front }
  }

  /** The book has something below its foot that isn't a board, so its ribbon stays between the pages. */
  get keepsRibbonIn(): boolean {
    return this.isAtCrate || this.isOnLift
  }

  get hasCloth(): boolean {
    return this.drawn.some(({ rules }) => rules.isCloth)
  }

  private stepCloth(seconds: number): boolean {
    if (!this.hasCloth) return false
    const isShifting = this.overhang.step(seconds)
    return this.cloth.step(this.pose.x, seconds) || isShifting
  }
}

/** An item has the width of its place before it goes there. */
const FOLDED_BEFORE: ReadonlySet<LegName> = new Set(['in', 'back'])
/** No ribbon is as long as this. */
const MOST_ABOVE_MM = 400
