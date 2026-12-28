import { CLOSED_CARTRIDGES, fillClosed, keepStart, OPEN_PLACES, paceOf, planSteps, type Direction } from '../../friends/rackPlan.ts'
import { LANE_Z, placeX, planStep, type LanePoint } from './friendsSetPlan.ts'

/** The time of the first step of a way, in seconds. */
const STEP_SECONDS = 0.44
/** The bodies between "You" and "+ New", with the ones in the closed half. */
export const LOOP_BODIES = OPEN_PLACES + CLOSED_CARTRIDGES

/** A cartridge of the loop: the index of its friend, or `null` for a place without one. */
export interface LoopBody extends LanePoint {
  friend: number | null
  /** It is in the closed half, and nothing moves. Nobody can see it. */
  isAway: boolean
}

interface Run {
  direction: Direction
  entering: readonly number[]
  step: number
  /** From 0 to 1 in this step. */
  time: number
}

/** The loop of the rack: which cartridge has which friend, and where it is. */
export class RowLoop {
  /** How many friends are left of the open places. While the row moves, it is the number at its end. */
  start = 0
  private count = 0
  /** The bodies in the open places and in the closed half, from the left. */
  private row = Array.from({ length: OPEN_PLACES }, (_, at) => at)
  private closed = Array.from({ length: CLOSED_CARTRIDGES }, (_, at) => OPEN_PLACES + at)
  private readonly friends: (number | null)[] = Array<number | null>(LOOP_BODIES).fill(null)
  /** The last step went there, so the gap of the closed half is at the opening of that side's end. */
  private last: Direction = 'left'
  private run: Run | null = null
  /** The reader wants another place while the row moves. */
  private next: number | null = null
  private steps = 0

  get isMoving(): boolean {
    return this.run !== null
  }

  /** How many places the row went to the left since the start. It goes on evenly while the row moves, and the thumb wheel turns with it. */
  get position(): number {
    const { run } = this
    if (!run) return this.steps
    const { row } = planStep(run.direction, run.time, this.last !== run.direction)
    // The second and the seventh cartridge stay in the row in both directions.
    return this.steps + (placeX(2) - (row[1]?.x ?? placeX(2))) / (placeX(1) - placeX(0))
  }

  /**
   * Another list of friends. A way that isn't done yet ends at once, because its friends may not be there any more.
   *
   * @param indexBefore the index of a friend in the list before, or -1. A friend in the row keeps its cartridge, so no cartridge jumps to the place of another one
   */
  setCount(count: number, start = this.start, indexBefore: (friend: number) => number = () => -1) {
    this.count = count
    this.run = this.next = null
    this.start = keepStart(start, count)
    const kept = this.row.map((_, at) => {
      const before = indexBefore(this.start + at)
      return before === -1 ? undefined : this.row.find((body) => this.friends[body] === before)
    })
    const others = this.row.filter((body) => !kept.includes(body))
    this.row = kept.map((body) => body ?? others.shift() ?? 0)
    for (const [at, body] of this.row.entries()) this.friends[body] = this.known(this.start + at)
  }

  goTo(start: number) {
    const to = keepStart(start, this.count)
    if (this.run) {
      this.next = to
      return
    }
    if (to === this.start) return
    this.begin(to)
  }

  private known(friend: number): number | null {
    return friend >= 0 && friend < this.count ? friend : null
  }

  private begin(to: number) {
    this.run = { ...planSteps(this.start, to), step: 0, time: 0 }
    this.start = to
    this.fill()
  }

  /** The names in the closed half before a step. Both openings have a cartridge in front of them then. */
  private fill() {
    const { run } = this
    if (!run) return
    const isLeft = run.direction === 'left'
    const beyond = (step: number) => (isLeft ? this.start + OPEN_PLACES + step : this.start - 1 - step)
    const coming = [...run.entering.slice(run.step), ...Array.from({ length: CLOSED_CARTRIDGES }, (_, step) => beyond(step))]
    // What went into the closed half stays there in its order. Before the first step, these are the next ones on that side.
    const edge = this.friends[(isLeft ? this.row[0] : this.row.at(-1)) ?? 0] ?? 0
    const side = isLeft ? this.closed : [...this.closed].reverse()
    const gone = Array.from({ length: 3 }, (_, at) => (at < run.step ? this.friends[side[at] ?? 0] ?? -1 : edge + (isLeft ? -1 : 1) * (at + 1)))
    const names = isLeft ? fillClosed(gone, coming) : fillClosed(gone, coming).reverse()
    for (const [at, body] of this.closed.entries()) this.friends[body] = this.known(names[at] ?? -1)
  }

  /** @returns `false` when the row stands still */
  move(seconds: number): boolean {
    let left = seconds
    while (this.run) {
      const { run } = this
      const length = STEP_SECONDS * paceOf(run.step)
      const rest = (1 - run.time) * length
      if (left < rest) {
        run.time += left / length
        return true
      }
      left -= rest
      this.endStep(run)
    }
    return false
  }

  /** The row is at its end at once, for a reader who wants calm motion. */
  finish() {
    while (this.run) this.endStep(this.run)
  }

  private endStep(run: Run) {
    const [first = 0, ...others] = this.row
    if (run.direction === 'left') {
      this.row = [...others, this.closed.at(-1) ?? 0]
      this.closed = [first, ...this.closed.slice(0, -1)]
    } else {
      const [out = 0, ...rest] = this.closed
      this.closed = [...rest, this.row.at(-1) ?? 0]
      this.row = [out, ...this.row.slice(0, -1)]
    }
    this.last = run.direction
    this.steps += run.direction === 'left' ? 1 : -1
    run.step++
    run.time = 0
    if (this.next !== null) {
      // The names of the row say where it is now, also in the middle of a far jump.
      const now = this.friends[this.row[0] ?? 0] ?? 0
      const isInOrder = this.row.every((body, at) => this.friends[body] === now + at)
      if (isInOrder || run.step === run.entering.length) {
        const to = this.next
        this.next = null
        this.start = now
        this.run = null
        if (to !== now) this.begin(to)
        return
      }
    }
    if (run.step === run.entering.length) this.run = null
    else this.fill()
  }

  /** All cartridges, in the order of the bodies. */
  bodies(): LoopBody[] {
    const { run } = this
    const direction = run?.direction ?? 'left'
    const { row, closed } = planStep(direction, run?.time ?? 0, this.last !== direction)
    const found: LoopBody[] = Array.from({ length: LOOP_BODIES }, () => ({ friend: null, isAway: true, x: 0, z: 0 }))
    for (const [at, body] of this.row.entries()) found[body] = { friend: this.friends[body] ?? null, isAway: false, ...(row[at] ?? { x: placeX(at + 1), z: LANE_Z.open }) }
    for (const [at, body] of this.closed.entries()) found[body] = { friend: this.friends[body] ?? null, isAway: !run, ...(closed[at] ?? { x: placeX(at + 1), z: LANE_Z.closed }) }
    return found
  }
}
