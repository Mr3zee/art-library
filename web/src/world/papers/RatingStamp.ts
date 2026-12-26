import { quartersOf, wholeOf, type Quarters } from '../ratingRing.ts'

/** The faces of the brass wheel on the stamp. */
export const FACES = ['.00', '.25', '.50', '.75'] as const

/** The rating 10 in quarters. No rating is above it. */
const MOST = 40

/** What the paper shows. All ratings are in quarters, and `null` is no print. */
interface Print {
  shown: number | null
  /** The print that goes away. */
  old: number | null
  /** `falls`: the stamp is on its way, and it brings `shown` for `old`. `lands`: `shown` is on the paper. `fades`: the user removed `old`. */
  change: 'none' | 'falls' | 'lands' | 'fades'
}

export interface StampState {
  face: Quarters
  print: Print
  /** What a screen reader says about the last action. */
  message: string
}

/** The hands of the reader and the things that they move. */
export interface StampParts {
  /** The line gets the rating. */
  write: (rating: number | null) => void
  /** The stamp falls on a number. Returns `false` when no stamp falls, so the print is there at once. Otherwise `landed` follows. */
  press: (whole: number) => boolean
  /** The wheel turns by some faces to the face `face`. */
  turn: (face: Quarters, steps: number) => void
  /** The wheel moves a little against its stop, and springs back. */
  refuse: (steps: number) => void
  /** The print goes away. */
  erase: () => void
  /** Nothing moves, so the print changes at once. */
  isStill: () => boolean
}

/**
 * The stamp for the rating of one line, with its brass wheel (P-082). A press on a number prints the number with the face of
 * the wheel. A turn after the press changes the rating at once, and the stamp falls again after the last turn.
 */
export class RatingStamp {
  state: StampState = { face: 0, print: { shown: null, old: null, change: 'none' }, message: '' }
  private readonly parts: StampParts
  private line: string | null = null
  private rating: number | null = null
  private wait = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private readonly listeners = new Set<() => void>()

  constructor(parts: StampParts) {
    this.parts = parts
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  readonly snapshot = () => this.state

  /** @param wait the time after the last turn until the stamp falls again, in milliseconds */
  waitFor(wait: number) {
    this.wait = wait
  }

  /** The line `line` is open. The wheel has the face of its rating. The same line again changes nothing. */
  start(line: string, rating: number | null) {
    if (line === this.line) return
    this.stop()
    this.line = line
    this.rating = rating
    const face = rating === null ? 0 : quartersOf({ quarters: rating })
    this.turnTo(face)
    this.set({ face, print: { shown: rating, old: null, change: 'none' }, message: '' })
  }

  /** The line is closed, so the stamp doesn't fall anymore. */
  close() {
    this.stop()
    this.line = null
  }

  private stop() {
    clearTimeout(this.timer)
  }

  /** A press on a printed number. A press on the stamped number removes the rating. */
  press(whole: number) {
    this.stop()
    const isStamped = this.rating !== null && wholeOf({ quarters: this.rating }) === whole
    this.rating = isStamped ? null : Math.min(MOST, whole * 4 + this.state.face)
    this.parts.write(this.rating)
    // There is nothing above 10. A line without a rating is as a new one, so the next whole rating is one press again.
    const face = this.rating === null || this.rating === MOST ? 0 : this.state.face
    this.turnTo(face)
    if (this.rating === null) {
      this.parts.erase()
      this.set({ face, print: { shown: null, old: this.visible, change: 'fades' }, message: 'No rating' })
    } else {
      this.set({ face })
      this.land()
    }
  }

  /** A digit on the keyboard. It never removes a rating. */
  stampNumber(whole: number) {
    if (this.rating === null || wholeOf({ quarters: this.rating }) !== whole) this.press(whole)
  }

  /** Turns the wheel. A positive number goes from .00 to .25. */
  turn(steps: number) {
    if (steps === 0) return
    if (this.rating === MOST) {
      this.parts.refuse(Math.sign(steps))
      this.set({ message: 'No rating is above 10.' })
      return
    }
    const face = ((((this.state.face + steps) % 4) + 4) % 4) as Quarters
    this.parts.turn(face, steps)
    if (this.rating === null) {
      this.set({ face, message: `The wheel is on ${FACES[face]}.` })
      return
    }
    this.rating = wholeOf({ quarters: this.rating }) * 4 + face
    this.parts.write(this.rating)
    this.set({ face, message: nameOf(this.rating) })
    this.stop()
    const print = () => {
      // The wheel can go round to the face that is on the paper already.
      if (this.rating !== this.state.print.shown) this.land()
    }
    if (this.wait > 0 && !this.parts.isStill()) this.timer = setTimeout(print, this.wait)
    else print()
  }

  private land() {
    const { rating } = this
    if (rating === null) return
    const old = this.visible
    const isFalling = this.parts.press(wholeOf({ quarters: rating }))
    this.set({ print: { shown: rating, old, change: isFalling ? 'falls' : 'lands' }, message: nameOf(rating) })
  }

  /** The foot of the stamp is on the paper. */
  landed() {
    const { print } = this.state
    if (print.change === 'falls') this.set({ print: { ...print, change: 'lands' } })
  }

  /** The print that the reader sees now. A stamp that is still in the air has printed nothing. */
  private get visible(): number | null {
    const { shown, old, change } = this.state.print
    return change === 'falls' ? old : shown
  }

  private turnTo(face: Quarters) {
    const steps = face - this.state.face
    // The wheel takes the short way.
    this.parts.turn(face, steps === 3 ? -1 : steps === -3 ? 1 : steps)
  }

  private set(change: Partial<StampState>) {
    this.state = { ...this.state, ...change }
    for (const listener of this.listeners) listener()
  }
}

const nameOf = (rating: number) => `${String(wholeOf({ quarters: rating }))}${rating % 4 === 0 ? '' : (FACES[rating % 4] ?? '').replace(/0$/, '')} of 10`

/** The rating of a key: 0 is 10. */
export const digitOf = (key: string) => (/^\d$/.test(key) ? Number(key) || 10 : null)

/** Turns a long way of the mouse wheel or of a finger into whole steps of the brass wheel. */
export class StepCounter {
  private rest = 0
  private last = 0
  private readonly size: number

  /** @param size the way for one step in CSS pixels */
  constructor(size: number) {
    this.size = size
  }

  /** @param time in milliseconds. After a pause, the way starts again. */
  add(way: number, time: number): number {
    if (time - this.last > PAUSE_MS || way * this.rest < 0) this.rest = 0
    this.last = time
    this.rest += way
    const steps = Math.trunc(this.rest / this.size) || 0
    this.rest -= steps * this.size
    return steps
  }
}

const PAUSE_MS = 250
