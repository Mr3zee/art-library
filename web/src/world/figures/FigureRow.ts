import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { BASE, FIGURE_PLACE, FIGURES, figureX, type FigureName } from './figurePlan.ts'
import { FiguresWay, LONGEST_STEP } from './FiguresWay.ts'

/** So far to the front, a figure passes the other one with space between their bases. */
const FRONT_MM = BASE.front - BASE.back + 8
const CLEAR_MM = BASE.front - BASE.back + 2
/** Before that, a figure moves only in the gap between two bases. */
const GAP_MM = (FIGURE_PLACE.pitch - BASE.width) / 2
/** The hand can pull a figure so far over the last place. */
const OVER_MM = 24
/** A hand that trembles between two places doesn't change the order again and again. */
const STAY_MM = 12
/** The share of its distance to the hand that a figure goes in one second is 1 - e^-18. */
const FOLLOW = 18
const AT_HAND_MM = 0.05

interface Place {
  x: FiguresWay
  z: FiguresWay
}

/** Takes a figure out of the order and puts it in at another place. */
const moved = (order: readonly FigureName[], name: FigureName, index: number): FigureName[] => {
  const others = order.filter((each) => each !== name)
  return [...others.slice(0, index), name, ...others.slice(index)]
}

/**
 * The places of the figures beside each other, from the middle of all of them.
 *
 * Invariant: no figure goes through another one. Only one figure at a time comes to the front, and it passes the others there. The others stay in
 * their row, and they move only while it is completely in front. It goes back when all figures are at their places. This is enough for two figures: with three,
 * a new order from outside can also need two figures of the row to pass each other.
 *
 * With the calm setting, no figure passes another one: all are at their places at once, and a figure in the hand is at the hand.
 */
export class FigureRow {
  order: readonly FigureName[] = FIGURES
  private readonly places = new Map<FigureName, Place>()
  private front: FigureName | null = null
  /** Where the hand wants the figure in front, or `null` without a hand. */
  private hand: number | null = null
  /** The place of the figure in front before it was in front. */
  private from = 0

  constructor() {
    for (const [index, name] of FIGURES.entries()) {
      this.places.set(name, { x: new FiguresWay(this.slot(index), 'motion.shutter'), z: new FiguresWay(0, 'motion.shutter-fast') })
    }
  }

  private slot(index: number): number {
    return figureX(index, this.order.length, 0)
  }

  /** The place where a figure is or goes. */
  slotOf(name: FigureName): number {
    return this.slot(this.order.indexOf(name))
  }

  /** The place where a figure is now. */
  placeOf(name: FigureName): { x: number; z: number } {
    const place = this.places.get(name)
    return { x: place?.x.x ?? 0, z: place?.z.x ?? 0 }
  }

  get held(): FigureName | null {
    return this.hand === null ? null : this.front
  }

  /** A hand that holds a figure still moves nothing. */
  get isMoving(): boolean {
    if (this.front === null) return false
    if (this.hand === null) return true
    const { x, z } = this.placeOf(this.front)
    return z < FRONT_MM || Math.abs(this.goal(z) - x) > 0 || [...this.places.values()].some((place) => place.x.isMoving)
  }

  /** All figures are at their places at once: nobody sees them, or the reader has the calm setting. */
  jump(order: readonly FigureName[]) {
    this.order = order
    this.front = this.hand = null
    for (const [name, { x, z }] of this.places) {
      x.jump(this.slotOf(name))
      z.jump(0)
    }
  }

  /** @param front the figure that passes the others, when none is in front already */
  arrange(order: readonly FigureName[], front: FigureName | undefined = order[0]) {
    if (order.every((name, index) => name === this.order[index])) return
    this.order = order
    if (this.front === null && front !== undefined) this.bringToFront(front)
  }

  private bringToFront(name: FigureName) {
    this.front = name
    this.from = this.placeOf(name).x
  }

  /**
   * The hand moves a figure. While another one is still in front, it does nothing, and the next move of the hand tries it again.
   *
   * @param x where the hand wants the middle of the figure
   */
  hold(name: FigureName, x: number) {
    if (this.front === null) this.bringToFront(name)
    if (this.front === name) this.hand = x
  }

  /**
   * The hand lets the figure go. A quick hand is faster than the figure, so the place of the hand counts.
   *
   * @param movable as for `step`
   */
  release(movable: number) {
    if (this.front !== null && this.hand !== null) this.follow(this.front, this.goal(CLEAR_MM), movable)
    this.cancel()
  }

  /** The figure isn't in the hand any more, and the order stays. */
  cancel() {
    this.hand = null
  }

  /** Where the figure in front can go now. */
  private goal(z: number): number {
    const [low, high] = z < CLEAR_MM ? [this.from - GAP_MM, this.from + GAP_MM] : [this.slot(0) - OVER_MM, this.slot(this.order.length - 1) + OVER_MM]
    return Math.max(low, Math.min(high, this.hand ?? 0))
  }

  /** @param movable the number of the figures that can change their order. They are the first ones */
  step(seconds: number, movable: number) {
    const { front } = this
    const place = front === null ? undefined : this.places.get(front)
    if (front === null || !place) return
    const isCalm = prefersReducedMotion()
    if (isCalm && this.hand === null) {
      this.jump(this.order)
      return
    }
    const { x, z } = place
    const isHome = (name: FigureName, way: FiguresWay) => !way.isMoving && way.x === this.slotOf(name)
    const isDone = this.hand === null && [...this.places].every(([name, each]) => isHome(name, each.x))
    z.goTo(isDone ? 0 : FRONT_MM)
    z.step(seconds)
    if (isDone) {
      if (!z.isMoving) this.front = null
      return
    }
    const isClear = z.x >= CLEAR_MM
    if (this.hand !== null) {
      const goal = this.goal(z.x)
      const next = goal + (x.x - goal) * Math.exp(-FOLLOW * Math.min(seconds, LONGEST_STEP))
      x.jump(isCalm || Math.abs(next - goal) < AT_HAND_MM ? goal : next)
      if (isClear) this.follow(front, x.x, movable)
    }
    if (!isClear) return
    for (const [name, each] of this.places) {
      if (name === front && this.hand !== null) continue
      each.x.goTo(this.slotOf(name))
      each.x.step(seconds)
    }
  }

  /** The figure in the hand is over the place of another one, so the other one makes way. */
  private follow(name: FigureName, x: number, movable: number) {
    const index = Array.from({ length: movable }, (_, at) => at).find((at) => Math.abs(this.slot(at) - x) < FIGURE_PLACE.pitch / 2 - STAY_MM)
    if (index !== undefined && this.order[index] !== name) this.order = moved(this.order, name, index)
  }
}
