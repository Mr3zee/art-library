import type { BookView, PlacedBookView } from 'art-library-client'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { Spring } from '../springs.ts'
import { bindingOf, depthOf, weightOf } from './bookStyle.ts'
import type { Binding } from './caseGeometry.ts'
import { createPose, mixPose, smooth, type Pose } from './pose.ts'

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

/** The way of a book between two places. */
interface Flight {
  /** `give` goes into the crate, and `sink` goes down in it. `emerge` comes out of a drawer, and `store` goes back into it. */
  kind: 'move' | 'drop' | 'arrive' | 'leave' | 'give' | 'sink' | 'emerge' | 'store'
  from: Pose
  time: number
  delay: number
  duration: number
  /** How far the book comes out of the shelf, so the books pass in front of each other. */
  out: number
}

const RADIANS = Math.PI / 180
/** The yaw of a book in the hand: the reader sees a part of its cover. */
const HAND_YAW = -24 * RADIANS
/** The part of a drop until the book is in front of its place. Then it slides in. */
const APPROACH = 0.64
const FALL_MM = 4
/** The turn of a book that a hand carries from a drawer. The reader sees its cover, as on an index card. */
const CARRY_YAW = -80 * RADIANS
const DRAWER_SIZE = 0.6
/** The free space in front of the furniture: the crate and an open drawer are behind it. */
const LANE_MM = 96
/** The space between the furniture and a book that turns in front of its gap. The knobs of the doors are behind it. */
const TURN_MM = 24
/** The parts of the way between a drawer and a board, from 0 in the drawer to 1 on the board. */
const WAY = { risen: 0.2, lane: 0.36, arrived: 0.64, turned: 0.76, inside: 0.96 }

/** An open drawer: its free space in the room, in front of its index cards. */
export interface DrawerSpace {
  /** The middle of the drawer. */
  x: number
  back: number
  front: number
  width: number
  bottom: number
  top: number
}

/** What a hand carries at one time between a drawer and a board: one book, or a small stack. The books keep their order. */
export class Load {
  readonly drawer: DrawerSpace
  readonly books: readonly Actor[]
  readonly width: number
  readonly height: number
  /** The size in the drawer. */
  readonly size: number
  private readonly thickness: number
  /** The distance of each book from the first one. It stays the same in the hand, also when the places on the board change. */
  private readonly offsets: ReadonlyMap<Actor, number>

  constructor(drawer: DrawerSpace, books: readonly Actor[]) {
    const [first, last] = [books[0], books.at(-1)]
    this.drawer = drawer
    this.books = books
    this.offsets = new Map(books.map((book) => [book, book.place.x - (first ?? book).place.x]))
    this.width = Math.max(...books.map(({ place }) => place.book.widthMm))
    this.height = Math.max(...books.map(({ place }) => place.book.heightMm))
    this.thickness = first && last ? last.place.x - first.place.x + last.place.book.thicknessMm : 0
    const [across, deep] = this.turned
    this.size = Math.min(DRAWER_SIZE, (drawer.width - 4) / across, (drawer.front - drawer.back) / deep)
  }

  /** The width and the depth in the room while the covers look to the reader. */
  private get turned(): readonly [number, number] {
    const [sin, cos] = [Math.sin(-CARRY_YAW), Math.cos(CARRY_YAW)]
    return [this.width * sin + this.thickness * cos, this.width * cos + this.thickness * sin]
  }

  /**
   * The place of a book on the way: up out of the drawer, forward into the free space in front of the furniture, along it
   * to the front of the gap, a turn there, and straight in. Nothing solid is on this way. The way back is the same.
   *
   * @param goal the place of the book on its board, upright
   * @param share from 0 in the drawer to 1 on the board
   */
  readPose(pose: Pose, book: Actor, goal: Pose, share: number) {
    const { drawer, width, height, size } = this
    const { risen, lane, arrived, turned, inside } = WAY
    const offset = this.offsets.get(book) ?? 0
    const forward = smooth(risen, lane, share)
    const across = smooth(risen + 0.02, arrived, share)
    const turn = smooth(arrived - 0.06, turned, share)
    const slide = smooth(turned, inside, share)
    const yaw = CARRY_YAW * (1 - turn)
    const depth = width * Math.cos(yaw)
    const scale = mix(size, 1, forward)
    const start = drawer.top - 4 - height * size
    const over = drawer.top + 4 + 10 * smooth(risen * 0.5, lane, share)
    pose.size = scale
    pose.yaw = yaw
    pose.tip = 0
    pose.lean = 0
    pose.x = mix(drawer.x - (this.turned[0] * size) / 2, goal.x - offset, across) + Math.cos(yaw) * offset * scale
    // The shelves can still be on their way to the board. A book doesn't go down into the drawer again for a low one.
    const level = goal.y + FALL_MM * (1 - smooth(0.93, 1, share))
    const front = mix(Math.max(level, over), level, smooth(arrived, turned, share))
    pose.y = mix(mix(start, over, smooth(0, risen, share)), front, across)
    const clear = mix(mix(drawer.back, LANE_MM, forward), TURN_MM, turn)
    pose.z = mix(clear + depth * scale, goal.z, slide) - Math.sin(yaw) * offset * scale
  }
}

const mix = (from: number, to: number, share: number) => from + (to - from) * share
/** The way back is a little faster. */
const STORE_SECONDS = (tokens['motion.emerge'] / 1000) * 0.85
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
  /** The distance from the board while the board of the book moves up or down. */
  readonly shift: Spring
  readonly handX: Spring
  readonly handY: Spring
  readonly handZ: Spring
  readonly handYaw: Spring
  readonly handLean: Spring
  readonly handTip: Spring
  /** How much of the picture on the cover and of the text on the spine is visible. */
  readonly cover: Spring
  /** The picture that is on the cover now. */
  picture: string | null = null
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
  /** The book came out of a drawer and isn't on its board yet. */
  hasEmerged = false
  index = 0
  pageIndex = 0
  ribbonIndex = -1
  rest: number
  private flight: Flight | null = null
  private lastX = 0
  private speed = 0
  private readonly goal = createPose()
  private readonly stop = createPose()
  /** The place in the crate. */
  private readonly crate = createPose()
  /** The way between a drawer and the board: the books that go together, and the part of the way from the drawer. */
  private load: Load | null = null
  private way = 1
  /** The distance from the way at the start of the way back. */
  private readonly aside = createPose()

  constructor(place: Place, floor: number) {
    const weight = weightOf(place.book)
    const effect = tokens['motion.weight']
    const spring = (value: number, precision: number, name: 'motion.pull' | 'motion.settle' | 'motion.swing' | 'motion.follow') =>
      new Spring(value, precision, tokens[name], weight, effect)
    this.place = place
    this.weight = weight
    this.binding = bindingOf(place.book)
    this.rest = -depthOf(place.book)
    this.tip = spring(0, 0.002, 'motion.pull')
    this.pull = spring(this.rest, 0.2, 'motion.pull')
    this.lean = spring(place.placed.leanDegrees * RADIANS, 0.0007, 'motion.swing')
    this.x = spring(place.x, 0.08, 'motion.settle')
    this.shift = spring(0, 0.08, 'motion.settle')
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
    this.pose.size = 1
    this.x.jump(this.place.x)
    this.shift.jump(0)
    this.lean.jump(this.place.placed.leanDegrees * RADIANS)
    this.tip.jump(0)
    this.pull.jump(this.rest)
    this.readShelf(floor)
    this.lastX = this.pose.x
  }

  private readShelf(floor: number) {
    const { pose } = this
    const { x, y } = standing(this.lean.value, this.place.book.thicknessMm)
    pose.x = this.x.value + x
    pose.y = floor + this.shift.value + y
    pose.z = this.pull.value
    pose.tip = this.tip.value
    pose.lean = this.lean.value
    pose.yaw = 0
  }

  /** The place of the book on its board at rest. */
  private readGoal(floor: number) {
    const { goal } = this
    goal.x = this.place.x
    goal.y = floor
    goal.z = this.rest
    goal.tip = 0
    goal.lean = this.place.placed.leanDegrees * RADIANS
    goal.yaw = 0
    goal.size = 1
  }

  take(lift: number) {
    const { pose } = this
    this.mode = 'hand'
    this.flight = null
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
    this.handZ.aim(lift)
    this.handYaw.aim(HAND_YAW)
  }

  carryTo(x: number, y: number) {
    this.handX.aim(x)
    this.handY.aim(y)
  }

  /** Sends the book to its place. A new flight starts where the book is now. */
  fly(kind: Flight['kind'], delay = 0, order = 0) {
    const { place, pose } = this
    const reach = Math.min(place.book.widthMm, 150)
    const seconds = tokens['motion.travel'].duration * (0.85 + this.weight * tokens['motion.weight'] * 0.5)
    this.mode = 'flight'
    this.isCut = false
    this.flight = {
      kind,
      from: { ...pose },
      time: 0,
      delay,
      duration: kind === 'move' ? seconds * 2 : seconds * 1.35,
      out: reach + (order % 3) * 18,
    }
    if (prefersReducedMotion()) this.flight.time = Infinity
  }

  /** The book goes from the hand into the crate. */
  give(pose: Pose) {
    Object.assign(this.crate, pose)
    this.fly('give')
  }

  /** The book is in the crate already. */
  stand(pose: Pose) {
    Object.assign(this.crate, pose)
    Object.assign(this.pose, pose)
    this.mode = 'crate'
    this.flight = null
  }

  sink() {
    this.fly('sink')
    if (this.flight) this.flight.duration = tokens['motion.sink'] / 1000
  }

  /**
   * The book comes out of a drawer and goes to its place. The place can change on the way.
   *
   * @param frame the seconds of the current frame. The book starts at its end, otherwise a slow frame brings it near the last one.
   */
  emerge(load: Load, frame: number) {
    this.load = load
    this.way = (-frame * 1000) / tokens['motion.emerge']
    this.hasEmerged = true
    this.readGoal(0)
    load.readPose(this.pose, this, this.goal, 0)
    this.fly('emerge')
    if (this.flight) this.flight.duration = tokens['motion.emerge'] / 1000
  }

  /**
   * The book goes back into a drawer. A book that is still on its way out turns around.
   *
   * @param delay the seconds until the book leaves its board
   */
  store(load: Load, delay: number, floor: number) {
    const isOnWay = this.isEmerging
    if (!isOnWay) {
      this.load = load
      this.way = 1
    }
    this.readGoal(floor)
    this.goal.lean = 0
    const { aside, pose } = this
    this.load?.readPose(aside, this, this.goal, this.way)
    for (const key of ['x', 'y', 'z', 'tip', 'lean', 'yaw'] as const) aside[key] = pose[key] - aside[key]
    this.fly('store', isOnWay ? 0 : delay)
    if (this.flight) this.flight.duration = STORE_SECONDS
  }

  /** The seconds that this book is ahead of one that leaves its board now for the same drawer. */
  get lead(): number {
    return (1 - this.way) * STORE_SECONDS
  }

  /** The library keeps the book after all, so it turns around. */
  comeBack() {
    if (this.flight) Object.assign(this.flight, { kind: 'emerge', delay: 0, duration: tokens['motion.emerge'] / 1000 })
  }

  /** The book is on its way from a drawer to its place. The place can change on the way. */
  get isEmerging(): boolean {
    return this.flight?.kind === 'emerge'
  }

  /** The book is on its way back into a drawer. */
  get isStored(): boolean {
    return this.flight?.kind === 'store'
  }

  /** The book is on its way out of its row, and its neighbors must wait. */
  get isInGap(): boolean {
    return this.isStored && this.way > WAY.turned
  }

  /** The book is in the air in front of the furniture. */
  get isCarried(): boolean {
    return (this.isEmerging || this.isStored) && this.way < WAY.inside
  }

  /** The drawer must be open for this book. */
  get needsDrawer(): boolean {
    return this.isStored || this.isInDrawer
  }

  /** A part of the book is in a drawer or right above it. */
  get isInDrawer(): boolean {
    return (this.isEmerging || this.isStored) && this.way < WAY.lane
  }

  /** The book is on its way into the crate, in it, or on its way down. */
  get isGiven(): boolean {
    return this.mode === 'crate' || this.flight?.kind === 'give' || this.flight?.kind === 'sink'
  }

  get isSinking(): boolean {
    return this.flight?.kind === 'sink'
  }

  /** The book stays on its board: it only tips, swings, or gets its cover. */
  get isMotionSmall(): boolean {
    return this.mode === 'shelf' && this.x.isAtRest && this.shift.isAtRest
  }

  get isLeaving(): boolean {
    return this.flight?.kind === 'leave' || this.flight?.kind === 'store' || this.isGiven
  }

  /**
   * Moves the book for one frame.
   *
   * @returns `rest` when nothing moves, and `landed` for the frame in which a book comes to its board
   */
  step(seconds: number, floor: number): 'moving' | 'rest' | 'landed' | 'given' | 'gone' {
    const hasNewCover = this.cover.step(seconds)
    const hasNewText = this.text.step(seconds)
    let isMoving = hasNewCover || hasNewText
    let hasLanded = false
    if (this.mode === 'shelf') {
      const isTipping = this.tip.step(seconds)
      const isPulled = this.pull.step(seconds)
      const isLeaning = this.lean.step(seconds)
      // The neighbor stops the head of a book that falls to the side.
      if (this.lean.target > 0 && this.lean.value > this.lean.target) {
        this.lean.value = this.lean.target
        this.lean.velocity *= -0.2
      }
      const isSliding = this.x.step(seconds)
      const isShifting = this.shift.step(seconds)
      this.readShelf(floor)
      isMoving ||= isTipping || isPulled || isLeaning || isSliding || isShifting
    } else if (this.mode === 'hand') isMoving = this.stepHand(seconds) || isMoving
    else if (this.mode === 'flight') {
      const isOver = this.stepFlight(seconds, floor)
      if (isOver && (this.flight?.kind === 'leave' || this.flight?.kind === 'sink' || this.flight?.kind === 'store')) return 'gone'
      if (isOver && this.flight?.kind === 'give') {
        this.mode = 'crate'
        this.flight = null
        return 'given'
      }
      if (isOver) {
        const isCarried = this.isEmerging
        hasLanded = this.flight?.kind === 'drop' || this.flight?.kind === 'arrive' || isCarried
        this.settle(floor)
        // It stands straight for a moment, and then it leans on its neighbor.
        if (isCarried) {
          this.load = null
          this.lean.jump(0)
          this.readShelf(floor)
        }
      }
      isMoving = true
    }
    const isSwinging = this.stepRibbon(seconds)
    if (hasLanded) return 'landed'
    return isMoving || isSwinging ? 'moving' : 'rest'
  }

  private stepHand(seconds: number): boolean {
    const moves = [this.handX, this.handY, this.handZ, this.handYaw, this.handLean, this.handTip]
    let isMoving = false
    for (const spring of moves) isMoving = spring.step(seconds) || isMoving
    // The foot stays behind the hand: the book swings with its speed, and a heavy one swings less.
    const sway = tokens['motion.sway'] * RADIANS
    const limit = (value: number) => Math.max(-sway, Math.min(sway, value))
    const softness = 0.00026 * (1.3 - this.weight * 0.6)
    this.handLean.aim(limit(-this.handX.velocity * softness))
    this.handTip.aim(limit(this.handY.velocity * softness * 0.8))
    const { pose } = this
    pose.x = this.handX.value
    pose.y = this.handY.value
    pose.z = this.handZ.value
    pose.yaw = this.handYaw.value
    pose.lean = this.handLean.value
    pose.tip = this.handTip.value
    return isMoving
  }

  /** Returns `true` at the end. */
  private stepFlight(seconds: number, floor: number): boolean {
    const { flight, pose, goal, stop } = this
    if (!flight) return true
    flight.time += seconds
    const share = Math.min(1, Math.max(0, (flight.time - flight.delay) / flight.duration))
    this.readGoal(floor)
    if (flight.kind === 'give') {
      // Over the crate first, and then down into it with a growing speed.
      Object.assign(stop, this.crate, { y: Math.max(this.crate.y + 120, flight.from.y), lean: 0 })
      if (share < 0.45) mixPose(pose, flight.from, stop, smooth(0, 0.45, share))
      else mixPose(pose, stop, this.crate, ((share - 0.45) / 0.55) ** 2)
      return share >= 1
    }
    if (flight.kind === 'sink') {
      Object.assign(stop, flight.from, { y: flight.from.y - this.place.book.heightMm - 12 })
      mixPose(pose, flight.from, stop, share ** 2 * (3 - 2 * share))
      return share >= 1
    }
    if (flight.kind === 'emerge' || flight.kind === 'store') return this.stepCarry(seconds, flight)
    if (flight.kind === 'leave') {
      Object.assign(stop, flight.from, { z: flight.from.z + 260, y: flight.from.y + 30, yaw: HAND_YAW })
      mixPose(pose, flight.from, stop, smooth(0, 1, share))
      return share >= 1
    }
    if (flight.kind === 'move') {
      // The books come out of the shelf, pass in front of each other, and slide back in.
      const across = smooth(0.24, 0.74, share)
      mixPose(pose, flight.from, goal, across)
      const height = smooth(0, 0.26, share) * (1 - smooth(0.7, 1, share))
      pose.z = pose.z + flight.out * height
      return share >= 1
    }
    // First to the front of the place, then into the gap. The last millimeters are a fall.
    Object.assign(stop, goal, { z: Math.max(24, flight.from.z * 0.4), y: goal.y + FALL_MM, lean: 0 })
    if (share < APPROACH) mixPose(pose, flight.from, stop, smooth(0, APPROACH, share))
    else {
      const slide = smooth(APPROACH, 0.94, share)
      mixPose(pose, stop, goal, slide)
      pose.y = goal.y + FALL_MM * (1 - smooth(0.88, 1, share))
    }
    return share >= 1
  }

  /** Moves the book on the way between its drawer and its board, in the one direction or in the other. */
  private stepCarry(seconds: number, flight: Flight): boolean {
    const { goal, pose, aside } = this
    const isBack = flight.kind === 'store'
    const isWaiting = flight.time < flight.delay
    if (isWaiting && !isBack) return false
    // A book that waits for its turn stays on its board, also when the shelves move.
    const step = isWaiting ? 0 : flight.time === Infinity ? 1 : seconds / flight.duration
    this.way = Math.min(1, Math.max(0, this.way + (isBack ? -step : step)))
    goal.lean = 0
    this.load?.readPose(pose, this, goal, this.way)
    // A book leaves its row as it stands there, and gets straight in front of it.
    const share = isBack ? smooth(WAY.arrived, WAY.turned, this.way) : 0
    for (const key of ['x', 'y', 'z', 'tip', 'lean', 'yaw'] as const) pose[key] += aside[key] * share
    return this.way === (isBack ? 0 : 1)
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

const RIBBON_PUSH = 0.012
const MAX_SWING = 0.7
