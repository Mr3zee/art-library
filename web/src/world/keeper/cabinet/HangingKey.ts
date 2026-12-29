import { Handled } from '../../objects/handled.ts'
import { keyOnWay, type KeySource } from './keyWay.ts'

/** The places of a key on its way: out of the view, in front of its hook, and on it. */
export const PLACE = { away: 0, before: 1, onHook: 2 } as const

/**
 * One key of the cabinet on the way to its hook or back. A key never changes its form or its tag in the view: the old one goes away first, and then the
 * new one comes.
 */
export class HangingKey {
  /** What the tag of the key in the room says, or `null` without a key. */
  shown: string | null = null
  /** What the server says. */
  wanted: string | null = null
  /** The first motion of an action holds the key in front of its hook. */
  isHeld = false
  private readonly way: Handled
  private readonly from: KeySource

  constructor(from: KeySource, token: ConstructorParameters<typeof Handled>[2]) {
    this.from = from
    this.way = new Handled(PLACE.away, 0.0008, token)
  }

  get value(): number {
    return this.way.value
  }

  private get goal(): number {
    if (this.shown === null || this.shown !== this.wanted) return PLACE.away
    return this.isHeld ? PLACE.before : PLACE.onHook
  }

  get isMoving(): boolean {
    return this.shown !== this.wanted || !this.way.isAtRest || this.way.value !== this.goal
  }

  jump() {
    this.shown = this.wanted
    this.way.jump(this.goal)
  }

  /** @returns whether another key is in the room now, so its tag needs other words */
  step(seconds: number): boolean {
    const isChanged = this.way.value === PLACE.away && this.shown !== this.wanted
    if (isChanged) this.shown = this.wanted
    if (this.way.target !== this.goal) this.way.aim(this.goal)
    this.way.step(seconds)
    return isChanged
  }

  /** @param above the height over the hook where nobody sees a key */
  placeIn(above: number): { y: number; z: number } {
    return keyOnWay(this.from, this.way.value, above)
  }
}
