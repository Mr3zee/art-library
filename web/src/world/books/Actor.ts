import type { BookView, PlacedBookView } from 'art-library-client'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { Spring } from '../springs.ts'
import { bindingOf, depthOf, weightOf } from './bookStyle.ts'
import type { Binding } from './caseGeometry.ts'
import { createPose, mixPose, smooth, type Pose } from './pose.ts'
import type { RowBook } from './rowSpace.ts'
import { FRONT_MM, IN_SECONDS, moveOnTrack, type Shuffle, type Track } from './shuffle.ts'

export type Area = 'bookcase' | 'cart'

/** A book on a board. */
export interface Place {
  book: BookView
  placed: PlacedBookView
  /** The ID of the named shelf or of the cart. */
  row: string
  area: Area
  /** The number of the board from the top of the furniture. */
  board: number
  /** The left edge of the foot in the room. */
  x: number
}

/**
 * What a book must wait for before a part of its way: `start` is the book of the reader, `column` is a book that passes in
 * front of this one, `side` is a book in a lane behind the one of this book, `gap` is the free space on the board, and `crate` is the free space in the crate.
 */
export type Gate = 'start' | 'column' | 'side' | 'gap' | 'crate'

/** Tells a flying book whether its way is free. `sleep` is a wait for the user, so it has no limit and needs no frames. */
export type IsOpen = (actor: Actor, gate: Gate) => 'open' | 'wait' | 'sleep'

/**
 * One straight part of a way. `lane` comes straight to the front, `front` goes in front of the gap, and `in` goes straight
 * into it. `over`, `back`, and `fall` are the way into the crate, and `lift` is the way out of it.
 */
type LegName = 'lane' | 'front' | 'in' | 'over' | 'back' | 'fall' | 'lift' | 'away' | 'sink'

interface Leg {
  name: LegName
  seconds: number
  gate?: Gate
}

type FlightKind = 'move' | 'drop' | 'arrive' | 'leave' | 'give' | 'sink'

interface Flight {
  kind: FlightKind
  legs: Leg[]
  /** The start of the current leg, or `null` before the leg starts. */
  from: Pose | null
  time: number
  waited: number
  delay: number
}

export interface RunningShuffle extends Shuffle {
  /** The first lane for a single book in front of this group. */
  lanes: number
  /** The time since the start, in seconds. */
  time: number
  waited: number
  order: number
  /** It waits for the book of the reader, so it needs no frames. */
  isAsleep: boolean
}

/** The way of a book that changes its place together with other books. */
export interface Ride {
  shuffle: RunningShuffle
  track: Track
  from: Pose
  to: Pose
  /** The book goes to a board that isn't visible. */
  isDeparting: boolean
}

const RADIANS = Math.PI / 180
/** The yaw of a book in the hand: the reader sees a part of its cover. */
const HAND_YAW = -24 * RADIANS
/** A book this far out of its row is on its way. A book under the pointer is less far out. */
export const OUT_MM = 12
/** The last millimeters on a board are a fall, when the board above leaves space for it. */
const FALL_MM = 4
/** In millimeters for one second. */
const GIVE_WAY_SPEED = 1800
/** A book that waits longer goes on, so no mistake can stop it forever. */
const MAX_WAIT = 10
/** The depth of a lane for a single book. A book in the hand swings, so it needs more than its own width. */
export const LANE_MM = tokens['size.board-depth'] + 2
/** A head that swings back could touch a book in the lane behind. */
const MAX_TIP_BACK = -3 * RADIANS
const FADE = { duration: tokens['motion.fade'] / 500, bounce: 0 }

/** A book near the view, with its motions. */
export class Actor {
  place: Place
  binding: Binding
  mode: 'shelf' | 'hand' | 'flight' | 'crate' = 'shelf'
  readonly pose = createPose()
  readonly tip: Spring
  readonly pull: Spring
  readonly lean: Spring
  readonly x: Spring
  readonly handX: Spring
  readonly handY: Spring
  readonly handZ: Spring
  readonly handYaw: Spring
  readonly handLean: Spring
  readonly handTip: Spring
  /** How much of the picture on the cover and of the text on the spine is visible. */
  readonly cover: Spring
  readonly text: Spring
  readonly ribbon: Spring
  readonly weight: number
  /** The flight starts or ends on a board outside of the view, so the furniture cuts the book on its whole way. */
  isCut = false
  /** The reader has the book in front of them, so its place is empty. */
  isAway = false
  hasFocus = false
  /** The book is one of many that arrive together, so it makes no sound. */
  isSilent = false
  index = 0
  pageIndex = 0
  ribbonIndex = -1
  rest: number
  /** A book in front of the shelf has its own lane. The first lane is for the books that change their places together. */
  lane = 1
  /** A higher book that leans over this one leaves less space for a tip. */
  tipLimit = Infinity
  /** The time of the book in the crate is over before it is in it. */
  mustSink = false
  /** The book makes room for one behind it, so it waits further out. */
  isGivingWay = false
  /** A later action waits for an earlier one. */
  order = 0
  /** The width that the graphics card draws. A very wide book touches the back of the bookcase. */
  readonly width: number
  private readonly space: number
  private flight: Flight | null = null
  private ride: Ride | null = null
  private before = { x: 0, lean: 0 }
  private blocked = 0
  private lastX = 0
  private speed = 0
  private readonly goal = createPose()
  private readonly stop = createPose()
  private crateTop = 0
  /** The place in the crate. */
  private readonly crate = createPose()

  /** @param space the height between two boards */
  constructor(place: Place, floor: number, space: number) {
    const weight = weightOf(place.book)
    const effect = tokens['motion.weight']
    const spring = (value: number, precision: number, name: 'motion.pull' | 'motion.settle' | 'motion.swing' | 'motion.follow') =>
      new Spring(value, precision, tokens[name], weight, effect)
    this.place = place
    this.weight = weight
    this.binding = bindingOf(place.book)
    this.rest = -depthOf(place.book)
    this.width = drawnWidth(place.book)
    this.space = space
    this.tip = spring(0, 0.002, 'motion.pull')
    this.pull = spring(this.rest, 0.2, 'motion.pull')
    this.lean = spring(place.placed.leanDegrees * RADIANS, 0.0007, 'motion.swing')
    this.x = spring(place.x, 0.08, 'motion.settle')
    this.handX = spring(place.x, 0.1, 'motion.follow')
    this.handY = spring(floor, 0.1, 'motion.follow')
    this.handZ = spring(this.rest, 0.2, 'motion.pull')
    this.handYaw = spring(0, 0.001, 'motion.settle')
    this.handLean = spring(0, 0.0007, 'motion.swing')
    this.handTip = spring(0, 0.002, 'motion.swing')
    this.cover = new Spring(0, 0.01, FADE)
    this.text = new Spring(0, 0.01, FADE)
    this.ribbon = new Spring(0, 0.015, tokens['motion.ribbon'])
    this.settle(floor)
  }

  /** Puts the book on its board at once. */
  settle(floor: number) {
    this.mode = 'shelf'
    this.flight = null
    this.ride = null
    this.x.jump(this.place.x)
    this.lean.jump(this.place.placed.leanDegrees * RADIANS)
    this.tip.jump(0)
    this.pull.jump(this.rest)
    this.before = { x: this.x.value, lean: this.lean.value }
    this.readShelf(floor)
    this.lastX = this.pose.x
  }

  /** The board of the book has another height. */
  settleHeight(floor: number) {
    this.readShelf(floor)
  }

  private readShelf(floor: number) {
    const { pose } = this
    const { x, y } = standing(this.lean.value, this.place.book.thicknessMm)
    pose.x = this.x.value + x
    pose.y = floor + y
    pose.z = this.pull.value
    pose.tip = this.tip.value
    pose.lean = this.lean.value
    pose.yaw = 0
  }

  /** The place of the book on its board at rest. */
  goalAt(floor: number): Pose {
    const { goal } = this
    const lean = this.place.placed.leanDegrees * RADIANS
    const { x, y } = standing(lean, this.place.book.thicknessMm)
    goal.x = this.place.x + x
    goal.y = floor + y
    goal.z = this.rest
    goal.tip = 0
    goal.lean = lean
    goal.yaw = 0
    return goal
  }

  /** The hand pulls the book straight out of its row, and then the book follows it. */
  take() {
    const { pose } = this
    this.mode = 'hand'
    this.flight = null
    this.ride = null
    this.handX.jump(pose.x)
    this.handY.jump(pose.y)
    this.handZ.jump(pose.z)
    this.handYaw.jump(pose.yaw)
    this.handLean.jump(pose.lean)
    this.handTip.jump(pose.tip)
    this.handLean.aim(0)
    this.handTip.aim(0)
    // A finger pulls the head of the spine first, and the foot follows.
    this.handTip.push(tokens['motion.tip'] * RADIANS * 9)
    this.handZ.aim(this.laneZ)
    this.handYaw.aim(HAND_YAW)
  }

  /** The depth of the spine when the book is in its lane. */
  get laneZ(): number {
    return FRONT_MM + this.lane * LANE_MM + this.width
  }

  /** The lane is higher than the ones of the books that change their places now. */
  setLane(lane: number) {
    this.lane = lane
    if (this.mode === 'hand') this.handZ.aim(this.laneZ)
  }

  /** The back of the book is in front of the shelf, so the book can go to the side. */
  get isClear(): boolean {
    return this.pose.z - this.width >= FRONT_MM * 0.5
  }

  /** The book is in its lane, or almost. */
  get isInLane(): boolean {
    return this.pose.z >= this.laneZ - 30
  }

  /** The book is between its row and its lane, where the other lanes are. */
  get isComingOut(): boolean {
    return !this.isBehindLanes && this.pose.z > this.rest + OUT_MM && !this.isInLane
  }

  /** The largest tip that doesn't press the head against the board above or against a book that leans over this one. */
  get mostTip(): number {
    return Math.min(this.tipLimit, Math.max(0.005, Math.atan2(this.space - this.place.book.heightMm - 2, Math.min(this.place.book.widthMm, this.width))))
  }

  carryTo(x: number, y: number) {
    this.handX.aim(x)
    this.handY.aim(y)
  }

  private start(kind: FlightKind, legs: Leg[], delay = 0) {
    this.mode = 'flight'
    this.isCut = false
    this.isGivingWay = false
    this.ride = null
    // A heavy book is slower.
    const slower = 0.85 + this.weight * tokens['motion.weight'] * 0.5
    this.flight = { kind, legs: legs.map((leg) => ({ ...leg, seconds: prefersReducedMotion() ? 0 : leg.seconds * slower })), from: null, time: 0, waited: 0, delay }
  }

  /** The time to go across the room, in seconds. */
  private secondsTo(x: number, y: number): number {
    return Math.min(0.5, 0.12 + Math.hypot(x - this.pose.x, y - this.pose.y) / 1900)
  }

  /** The way to the lane of the book. A book that is there already needs no time. */
  private toLane(): Leg[] {
    const distance = this.laneZ - this.pose.z
    return distance > 4 ? [{ name: 'lane', seconds: 0.12 + distance / 2200, gate: 'column' }] : []
  }

  /** Sends the book from the hand or from the crate to its place. A new flight starts where the book is now. */
  drop(floor: number) {
    this.mustSink = false
    const goal = this.goalAt(floor)
    this.start('drop', [
      ...(this.isAtCrate ? [{ name: 'lift', seconds: 0.26, gate: 'start' } as const] : []),
      ...this.toLane(),
      { name: 'front', seconds: this.secondsTo(goal.x, goal.y) },
      { name: 'in', seconds: IN_SECONDS + 0.06, gate: 'gap' },
    ])
  }

  /** The book comes from the front, for example with a new library. */
  arrive(floor: number, delay = 0) {
    Object.assign(this.pose, this.goalAt(floor), { z: FRONT_MM + this.width })
    this.start('arrive', [{ name: 'in', seconds: IN_SECONDS + 0.2 }], delay)
  }

  /** The book isn't in the library anymore. */
  leave() {
    this.start('leave', [...this.toLane(), { name: 'away', seconds: 0.4 }])
  }

  /** The book goes to its new place together with other ones. */
  join(ride: Ride) {
    this.start(this.flight?.kind === 'drop' ? 'drop' : 'move', [])
    this.ride = ride
  }

  /** The book goes from the hand into the crate. @param top the height of its upper edge */
  give(pose: Pose, top: number) {
    Object.assign(this.crate, pose)
    this.crateTop = top
    this.start('give', [
      ...this.toLane(),
      { name: 'over', seconds: this.secondsTo(pose.x, top) },
      { name: 'back', seconds: 0.26, gate: 'crate' },
      { name: 'fall', seconds: 0.26 },
    ])
  }

  /** The book is in the crate already. */
  stand(pose: Pose, top: number) {
    this.crateTop = top
    Object.assign(this.crate, pose)
    Object.assign(this.pose, pose)
    this.mode = 'crate'
    this.flight = null
  }

  sink(isFast = false) {
    if (this.mode !== 'crate') {
      this.mustSink = true
      return
    }
    this.mustSink = false
    this.start('sink', [{ name: 'sink', seconds: (tokens['motion.sink'] / 1000) * (isFast ? 0.4 : 1) }])
  }

  /** The shelves travel, and a book on its way to them or from them goes with them. */
  travelWith(distance: number) {
    // The hand can't pull a book out of its row while the board moves away under it.
    if (this.mode === 'hand' && !this.isClear) {
      this.pose.y += distance
      this.handY.value += distance
    }
    if (this.mode !== 'flight' || this.isGiven) return
    this.pose.y += distance
    if (this.flight?.from) this.flight.from.y += distance
    if (this.ride) {
      this.ride.from.y += distance
      this.ride.to.y += distance
    }
  }

  /** The book is in the front of the shelf or on its way there, together with other books. */
  get isRiding(): boolean {
    return this.ride !== null
  }

  /** A book from the hand is in its lane in front of the shelf, so it can go on together with other books. */
  get isInFront(): boolean {
    return this.flight?.kind === 'drop' && !this.isRiding && !this.isGoingIn && this.isInLane
  }

  /** The book is in front of its gap and waits for it. */
  get isWaitingForGap(): boolean {
    return !this.isRiding && this.flight?.legs[0]?.name === 'in' && this.flight.from === null
  }

  /** The book has its lane and is on the way to it, also when it moved less than a millimeter. */
  get hasLane(): boolean {
    if (this.isClear) return false
    return this.mode === 'hand' ? this.handZ.velocity !== 0 : this.flight?.legs[0]?.name === 'lane' && this.flight.from !== null
  }

  /** A given book is still on its way to the crate, in front of the shelves. */
  get isPassing(): boolean {
    const name = this.flight?.legs[0]?.name
    return name === 'lane' || name === 'over'
  }

  /** The book must come out of its row, but it can't yet. */
  get isBehind(): boolean {
    return !this.isClear && (this.mode === 'hand' || this.flight?.legs[0]?.name === 'lane')
  }

  /** The book goes straight into its gap. */
  get isGoingIn(): boolean {
    return this.flight?.legs[0]?.name === 'in' && this.flight.from !== null
  }

  /** The book goes down into the crate, is in it, or comes out. */
  get isAtCrate(): boolean {
    const leg = this.flight?.legs[0]
    if (leg?.name === 'back') return this.flight?.from !== null
    return this.mode === 'crate' || leg?.name === 'fall' || leg?.name === 'sink' || leg?.name === 'lift'
  }

  /** The book left the lanes: it is over the crate or in it, or it is almost in its gap. */
  get isBehindLanes(): boolean {
    return (this.isAtCrate || this.isGoingIn) && this.pose.z < FRONT_MM + LANE_MM
  }

  /** Where the way of the book ends: the left end of its foot, seen from the front. */
  get end(): { x: number; y: number } {
    if (this.ride) return this.ride.to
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
    return this.mode === 'crate' || this.flight?.kind === 'give' || this.flight?.kind === 'sink'
  }

  get isSinking(): boolean {
    return this.flight?.kind === 'sink' || this.mustSink
  }

  /** The book stays on its board: it only tips, swings, or gets its cover. */
  get isMotionSmall(): boolean {
    return this.mode === 'shelf' && this.x.isAtRest
  }

  get isLeaving(): boolean {
    return this.flight?.kind === 'leave' || this.isGiven
  }

  /**
   * Moves the book for one frame.
   *
   * @param isOpen tells whether the way of a flying book is free
   * @returns `rest` when nothing moves, and `landed` for the frame in which a book comes to its board
   */
  step(seconds: number, floor: number, isOpen: IsOpen): 'moving' | 'rest' | 'landed' | 'given' | 'gone' {
    const hasNewCover = this.cover.step(seconds)
    const hasNewText = this.text.step(seconds)
    let isMoving = hasNewCover || hasNewText
    let hasLanded = false
    if (this.mode === 'shelf') {
      this.before = { x: this.x.value, lean: this.lean.value }
      const isTipping = this.tip.step(seconds)
      const isPulled = this.pull.step(seconds)
      const isLeaning = this.lean.step(seconds)
      const isSliding = this.x.step(seconds)
      // The spring swings a little further than the boards above and below allow.
      if (this.tip.value > this.mostTip) this.tip.hold(this.mostTip, 0)
      else if (this.tip.value < 0) this.tip.hold(0, 0)
      this.readShelf(floor)
      isMoving ||= isTipping || isPulled || isLeaning || isSliding
    } else if (this.mode === 'hand') isMoving = this.stepHand(seconds, isOpen) || isMoving
    else if (this.mode === 'flight') {
      const state = this.stepFlight(seconds, floor, isOpen)
      const kind = this.flight?.kind
      if (state === 'over') {
        if (kind === 'leave' || kind === 'sink') return 'gone'
        if (kind === 'give') {
          this.mode = 'crate'
          this.flight = null
          return 'given'
        }
        hasLanded = kind === 'drop' || kind === 'arrive'
        this.settle(floor)
      }
      isMoving ||= state !== 'asleep'
    }
    const isSwinging = this.stepRibbon(seconds)
    if (hasLanded) return 'landed'
    return isMoving || isSwinging ? 'moving' : 'rest'
  }

  /** The next motion starts where the book is now. With calm motion, the last step was a jump. */
  rememberPlace() {
    this.before = { x: this.x.value, lean: this.lean.value }
  }

  /** The book in its row, for the check of the space beside it. */
  get rowBook(): RowBook {
    const { thicknessMm: thickness, heightMm: height } = this.place.book
    if (this.mode === 'shelf') return { ...this.before, wantedX: this.x.value, wantedLean: this.lean.value, thickness, height, isFixed: false }
    const { lean } = this.pose
    const x = this.pose.x - standing(lean, thickness).x
    return { x, lean, wantedX: x, wantedLean: lean, thickness, height, isFixed: true }
  }

  /** The books beside this one leave only this space. @returns `false` when the book can't move for a long time */
  fit({ x, lean }: RowBook, seconds: number, floor: number): boolean {
    const isFree = x === this.x.value && lean === this.lean.value
    const isStuck = !isFree && Math.abs(x - this.before.x) < 0.02 && Math.abs(lean - this.before.lean) < 0.0002
    this.blocked = isStuck ? this.blocked + seconds : 0
    if (isFree) return true
    if (seconds > 0) {
      if (x !== this.x.value) this.x.hold(x, (x - this.before.x) / seconds)
      if (lean !== this.lean.value) this.lean.hold(lean, (lean - this.before.lean) / seconds)
    }
    this.readShelf(floor)
    return this.blocked < MAX_WAIT
  }

  private stepHand(seconds: number, isOpen: IsOpen): boolean {
    const { pose } = this
    const wasClear = this.isClear && (this.isInLane || isOpen(this, 'side') === 'open')
    const isFree = this.isClear || isOpen(this, 'column') === 'open'
    let isMoving = !isFree
    if (isFree) isMoving = this.handZ.step(seconds) || isMoving
    isMoving = this.handTip.step(seconds) || isMoving
    // In its row, the book can only come straight out.
    if (wasClear) for (const spring of [this.handX, this.handY, this.handYaw, this.handLean]) isMoving = spring.step(seconds) || isMoving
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
    return isMoving
  }

  /** `asleep` is a book that waits for the reader, so it needs no frames. */
  private stepFlight(seconds: number, floor: number, isOpen: IsOpen): 'moving' | 'over' | 'asleep' {
    const { flight, ride, pose } = this
    if (!flight) return 'over'
    if (ride) {
      if (!moveOnTrack(pose, ride.from, ride.to, ride.track, ride.shuffle, ride.shuffle.time)) return ride.shuffle.isAsleep ? 'asleep' : 'moving'
      this.ride = null
      if (ride.isDeparting) return 'over'
      flight.legs = [{ name: 'in', seconds: ride.shuffle.time === Infinity ? 0 : IN_SECONDS, gate: 'gap' }]
    }
    flight.delay -= seconds
    if (flight.delay > 0) return 'moving'
    const [leg] = flight.legs
    if (!leg) return 'over'
    if (!flight.from) {
      const state = leg.seconds > 0 && leg.gate ? isOpen(this, leg.gate) : 'open'
      if (state !== 'open') {
        if (state === 'sleep') return 'asleep'
        flight.waited += seconds
        if (this.isGivingWay) pose.z = Math.min(Math.max(pose.z, this.laneZ), pose.z + seconds * GIVE_WAY_SPEED)
        if (flight.waited < MAX_WAIT) return 'moving'
      }
      flight.from = { ...pose }
      flight.time = 0
      flight.waited = 0
    }
    flight.time += seconds
    const share = leg.seconds === 0 ? 1 : Math.min(1, flight.time / leg.seconds)
    this.moveOnLeg(leg.name, flight.from, share, floor)
    if (share < 1) return 'moving'
    flight.legs.shift()
    flight.from = null
    return flight.legs.length === 0 ? 'over' : 'moving'
  }

  /** A leaning book goes in and out along its own side, so it slides past the books beside it. */
  private overCrate(y: number): { x: number; y: number } {
    return { x: this.crate.x - (y - this.crate.y) * Math.tan(this.crate.lean), y }
  }

  private moveOnLeg(name: LegName, from: Pose, share: number, floor: number) {
    const { pose, stop, crate } = this
    const goal = this.goalAt(floor)
    const soft = smooth(0, 1, share)
    // Beside a leaning book, there is no space for a fall.
    const fall = this.tipLimit < Infinity ? 0 : Math.max(0, Math.min(FALL_MM, this.space - this.place.book.heightMm - 2))
    switch (name) {
      case 'lane':
        // The angles of the hand stay, because they need the space that the book has now.
        Object.assign(stop, from, { z: this.laneZ })
        break
      case 'front':
        Object.assign(stop, goal, { z: from.z, y: goal.y + fall })
        break
      case 'in':
        Object.assign(pose, goal, { z: from.z + (goal.z - from.z) * soft, y: goal.y + (from.y - goal.y) * (1 - smooth(0.84, 1, share)) })
        return
      case 'over':
        Object.assign(stop, crate, this.overCrate(this.crateTop), { z: from.z })
        break
      case 'back':
        Object.assign(stop, crate, this.overCrate(this.crateTop))
        break
      case 'fall':
        mixPose(pose, from, crate, share ** 2)
        return
      case 'lift':
        Object.assign(stop, crate, this.overCrate(Math.max(from.y, this.crateTop)))
        break
      case 'away':
        Object.assign(stop, from, { z: from.z + 160, y: from.y + 30, yaw: HAND_YAW })
        break
      case 'sink':
        Object.assign(stop, crate, this.overCrate(from.y - this.place.book.heightMm - 12))
        break
    }
    mixPose(pose, from, stop, soft)
  }

  /** The ribbon is a small pendulum on the head of the book. */
  private stepRibbon(seconds: number): boolean {
    if (this.ribbonIndex < 0) return false
    const x = this.pose.x - this.pose.lean * this.place.book.heightMm
    const speed = seconds > 0 ? (x - this.lastX) / Math.max(seconds, 1 / 240) : 0
    this.lastX = x
    const change = speed - this.speed
    this.speed = speed
    if (Math.abs(change) > 0.5) this.ribbon.push(-change * RIBBON_PUSH)
    this.ribbon.value = Math.max(-MAX_SWING, Math.min(MAX_SWING, this.ribbon.value))
    return this.ribbon.step(seconds)
  }
}

/**
 * A book that leans to the left stands on its left corner, and one that leans to the right stands on its right corner.
 * The place of a book is its left corner, so it moves up in the second case. Otherwise the book sinks into the board.
 */
function standing(lean: number, thickness: number): { x: number; y: number } {
  return lean >= 0 ? { x: 0, y: 0 } : { x: thickness * (1 - Math.cos(lean)), y: -thickness * Math.sin(lean) }
}

/** The width of a book on its board. The deepest place is a little less than the board. */
export function drawnWidth(book: BookView): number {
  return Math.min(book.widthMm, tokens['size.board-depth'] - tokens['size.setback'] - 8)
}

const RIBBON_PUSH = 0.012
const MAX_SWING = 0.7
