import type { Bay, Box } from '../room.ts'
import type { FloorPart } from './floorBoard.ts'

/** The place of the lift for new things: a low counter in front of the base of the furniture, with an opening in its top. */
export interface LiftPlace {
  /** The body of the counter, from the floor to its top. */
  counter: Box & { front: number }
  /** The top board goes over the body by this at the left, at the right, and at the front. */
  over: number
  /** The opening in the top, and the shaft below it. */
  hole: FloorPart
  /** The way of the platform up to the top of the counter. */
  way: number
  /** A thing stands on the platform with its cover to the reader, against a rail, or with its edge to the reader, as on a board with a groove. */
  shows: 'cover' | 'edge'
  /** An open flap leans to the outside by this angle over its hinges, so its weight holds it open. */
  lean: number
  /** `reach`: the end of its grip in front of the counter. */
  crank: { x: number; y: number; radius: number; reach: number }
}

/** The thickness of a flap. */
export const FLAP_MM = 5
/** The radius of the pin of a hinge. The pin lies on the counter. */
export const PIN_MM = 1.2
/** Between the flaps, and between a flap and the edge of the opening. */
export const PLAY_MM = 0.5
/** The platform and the rail at its back. The rail holds the foot of a thing, so it is only as high as a finger is thick, and the thing hides most of it. */
export const PLATFORM = { play: 1.5, thick: 6, rest: { thick: 4, high: 18, beside: 14 } }
/** The top of a thing is this far below the top of the counter while the platform is down. The flaps are between them. */
export const BELOW_MM = 20
/** The shaft goes on below the platform by this. */
export const PIT_MM = 36

/** The largest book of the room: from the spine to the edge of its cover, and its height with the air above it. */
const LARGEST_BOOK = { depth: 183, height: 262 }
/** The opening starts in front of the knobs of the doors. A pair of doors can end below the base, and then its knobs are right above the counter. */
const BOOK_LIFT = { beside: 21, back: 22, deep: 88, wall: { left: 8, right: 12 }, front: 11, inBay: 2, over: 3, lean: (12 * Math.PI) / 180, crank: { fromRight: 17.5, y: 27, radius: 13, reach: 27.7 } }

/**
 * The lift of the books stands at the right end of the base. Books and shelf labels on their way to a lower board pass above the base, so the hinges of
 * the shut lift end there too, and the counter is lower than the base by the pins.
 *
 * @param base the height of the base
 */
export function bookLift(bay: Bay, floor: number, base: number): LiftPlace {
  const top = base - 2 * PIN_MM
  const right = bay.right - BOOK_LIFT.inBay
  const hole = { left: right - LARGEST_BOOK.depth - BOOK_LIFT.beside, right, back: BOOK_LIFT.back, front: BOOK_LIFT.back + BOOK_LIFT.deep }
  const counter = { left: hole.left - BOOK_LIFT.wall.left, right: hole.right + BOOK_LIFT.wall.right, bottom: floor, top, front: hole.front + BOOK_LIFT.front }
  const { over, lean, crank: { fromRight, y, radius, reach } } = BOOK_LIFT
  return { counter, over, hole, way: LARGEST_BOOK.height + BELOW_MM, shows: 'cover', lean, crank: { x: counter.right - fromRight, y: floor + y, radius, reach } }
}

/** The pin of a flap. It is outside of the opening, so an open flap leaves the whole opening free. */
export const pinOf = ({ hole, counter }: LiftPlace, side: 'left' | 'right') =>
  ({ x: side === 'left' ? hole.left - FLAP_MM - PIN_MM : hole.right + FLAP_MM + PIN_MM, y: counter.top + PIN_MM })

/** From the pin to the free edge of a flap. */
export const flapReach = ({ hole }: LiftPlace) => (hole.right - hole.left) / 2 + FLAP_MM + PIN_MM - PLAY_MM / 2

/** The part of the front that the counter with its open flaps needs. A thing on the platform can be higher. */
export function liftRegion(lift: LiftPlace): Box {
  const { counter, over } = lift
  const [left, right] = [pinOf(lift, 'left').x, pinOf(lift, 'right').x]
  const lean = flapReach(lift) * Math.sin(lift.lean)
  return { left: Math.min(counter.left - over, left - lean), right: Math.max(counter.right + over, right + lean), bottom: counter.top, top: counter.top + PIN_MM + flapReach(lift) }
}

/** A thing lower than the top of the counter passes in front of its crank. */
const AIR_MM = 2

/** The part of the room that the counter and its crank need in front of the furniture. */
export const spaceOfCounter = ({ counter, over, crank }: LiftPlace) =>
  ({ left: counter.left - over, right: counter.right + over, top: counter.top, front: counter.front + Math.max(over, crank.reach) + AIR_MM })

/** The front side of the rail, where the back of a thing stands. */
export const restFront = ({ hole }: LiftPlace) => hole.back + PLATFORM.play + PLATFORM.rest.thick

/**
 * The turns of the crank. One winch does all: its first turns pull the flaps up, and the next ones pull the platform. At both ends, the grip hangs
 * down.
 */
export const TURNS = { flaps: 0.75, all: 2 }
/** The cords of the platform get tight in this part of its way, so it starts softly. */
const TIGHT = 0.3
/** The part of the time in which the crank gets its full speed, and the same at its end. */
const SOFT = 0.28

/** The angle of the flaps, from 0 for shut. The cord pulls them over their last degrees slowly. */
export const flapAngle = (turns: number, { lean }: Pick<LiftPlace, 'lean'>) => (Math.PI / 2 + lean) * Math.sin((Math.min(1, Math.max(0, turns / TURNS.flaps)) * Math.PI) / 2)

/** How far the platform is up, from 0 to 1. */
export function platformShare(turns: number): number {
  const share = Math.min(1, Math.max(0, (turns - TURNS.flaps) / (TURNS.all - TURNS.flaps)))
  return (share < TIGHT ? share ** 2 / (2 * TIGHT) : share - TIGHT / 2) / (1 - TIGHT / 2)
}

/** Where the winch goes. `open`: the flaps are open, and the platform is down. */
export type LiftGoal = 'shut' | 'open' | 'up'
const TURNS_OF: Record<LiftGoal, number> = { shut: 0, open: TURNS.flaps, up: TURNS.all }

/** The winch with its crank. It starts and stops softly, and it can turn around at any time. */
export class Winch {
  turns = 0
  speed = 0
  goal: LiftGoal = 'shut'
  private readonly most: number
  private readonly gain: number

  /** @param seconds the time of the whole way */
  constructor(seconds: number) {
    this.most = TURNS.all / (seconds * (1 - SOFT))
    this.gain = this.most / (seconds * SOFT)
  }

  get isAtRest(): boolean {
    return this.turns === TURNS_OF[this.goal] && this.speed === 0
  }

  /** The platform is at the lower end of its way. */
  get isDown(): boolean {
    return this.turns <= TURNS.flaps
  }

  get isUp(): boolean {
    return this.turns === TURNS.all
  }

  get isShut(): boolean {
    return this.turns === 0
  }

  /** @returns `false` at rest */
  step(seconds: number): boolean {
    if (this.isAtRest) return false
    const goal = TURNS_OF[this.goal]
    for (let left = seconds; left > 0; left -= STEP) {
      const part = Math.min(STEP, left)
      const way = goal - this.turns
      // The fastest speed that can still end at the goal. Its last part gets slower and slower, so the winch doesn't hit its stop.
      const wanted = Math.sign(way) * Math.min(this.most, Math.sqrt(2 * BRAKE * this.gain * Math.abs(way) + CREEP ** 2) - CREEP)
      const change = this.gain * part
      this.speed += Math.max(-change, Math.min(change, wanted - this.speed))
      this.turns += this.speed * part
      if (Math.abs(goal - this.turns) < NEAR && Math.abs(this.speed) < NEAR_SPEED) {
        this.jump(this.goal)
        return true
      }
      // The winch has a stop at both ends.
      if (this.turns < 0 || this.turns > TURNS.all) {
        this.turns = Math.max(0, Math.min(TURNS.all, this.turns))
        this.speed = 0
      }
    }
    return true
  }

  jump(goal: LiftGoal) {
    this.goal = goal
    this.turns = TURNS_OF[goal]
    this.speed = 0
  }
}

/** What the lift asks the room in each step. */
export interface LiftNeeds {
  /** Another thing is in the region of the flaps, or it waits to go there. */
  isCrossed: boolean
  /** One more thing waits for the platform. */
  hasNext: boolean
}

/** The work of the lift: one thing after the other gets on the platform below the shut flaps, goes up, and leaves to the front. */
export class LiftRun {
  readonly winch: Winch
  /** The thing on the platform. */
  load: string | null = null
  /** The thing on the platform isn't an item, for example the light table. It says itself when it leaves. */
  isGuest = false
  /** The guest goes down with the platform. */
  isSinking = false

  constructor(seconds: number) {
    this.winch = new Winch(seconds)
  }

  /** The next thing can get on the platform. Nobody sees the platform there. */
  get isFree(): boolean {
    return this.load === null && this.winch.isDown
  }

  /** The flaps are shut, so another thing can cross the counter. */
  get isShut(): boolean {
    return this.winch.isShut
  }

  /** @returns `false` while the platform isn't free */
  take(id: string, isGuest = false): boolean {
    if (!this.isFree) return false
    this.load = id
    this.isGuest = isGuest
    return true
  }

  /** The thing is in front of the counter, or it isn't in the room any more. */
  leave(id: string) {
    if (this.load !== id) return
    this.load = null
    this.isGuest = this.isSinking = false
  }

  /** @returns `false` at rest */
  step(seconds: number, { isCrossed, hasNext }: LiftNeeds): boolean {
    const { winch } = this
    // A thing that is on its way up goes on. Before that, the lift lets the other things cross first: one of them can wait behind the flaps.
    if (this.isSinking) winch.goal = 'shut'
    else if (this.load !== null && (!winch.isDown || !isCrossed)) winch.goal = 'up'
    else winch.goal = hasNext && !isCrossed ? 'open' : 'shut'
    return winch.step(seconds)
  }
}

const STEP = 1 / 480
const NEAR = 0.002
const NEAR_SPEED = 0.12
/** The part of the force of the winch that stops it, and the speed below which it creeps to its goal. */
const BRAKE = 0.85
const CREEP = 0.25
