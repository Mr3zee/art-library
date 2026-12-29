import { tokens } from '../../../design/design.ts'
import { prefersReducedMotion } from '../../../design/reducedMotion.ts'
import { playSound } from '../../../sound/player.ts'
import { Handled } from '../../objects/handled.ts'
import { breakingAt, BREAKING_SECONDS, CALM, type Breaking } from './breakingTime.ts'
import type { Letter } from './letterCorner.ts'

const SLIDE = { duration: (tokens['motion.turn'] / 1000) * 0.4, bounce: 0 }
const WHOLE = { crack: 0, open: 0 }

/** The envelope behind one strip. */
class SlidingLetter implements Letter {
  private readonly way = new Handled(0, 0.002, SLIDE, 0.04)
  private isWanted = false
  /** The seconds since its seal began to break, or `null` for a whole seal. */
  private broken: number | null = null
  private now: Breaking = { ...WHOLE, out: 0 }

  get out() { return this.now.out }
  get crack() { return this.now.crack }
  get open() { return this.now.open }
  get isBreaking() { return this.broken !== null }
  get isAtRest() { return !this.isBreaking && this.way.isAtRest }

  /** An envelope with a broken seal goes away first, and the next one comes after it. @returns `true` when the envelope starts to move */
  aim(isOut: boolean): boolean {
    if (this.isWanted === isOut) return false
    this.isWanted = isOut
    if (this.isBreaking) return false
    this.way.aim(Number(isOut))
    return true
  }

  jump(isOut: boolean) {
    this.isWanted = isOut
    this.broken = null
    this.way.jump(Number(isOut))
    this.now = { ...WHOLE, out: Number(isOut) }
  }

  /** Breaks the seal of an envelope that is completely out of its slit. */
  break() {
    if (this.isBreaking || this.way.value !== 1 || !this.way.isAtRest) return
    this.isWanted = false
    this.broken = 0
    playSound('tear', { weight: 0.1 })
  }

  step(seconds: number) {
    if (this.broken !== null) {
      this.broken += seconds * (prefersReducedMotion() ? CALM : 1)
      this.now = breakingAt(this.broken)
      if (this.broken < BREAKING_SECONDS) return
      // Behind the strip, nobody sees that the next envelope has a whole seal.
      this.broken = null
      this.way.jump(0)
      this.way.aim(Number(this.isWanted))
    } else this.way.step(seconds)
    this.now = { ...WHOLE, out: this.way.value }
  }
}

export interface LettersAim {
  /** The readers whose envelopes are out. */
  readers: ReadonlySet<string>
  /** The readers whose links are too old now. */
  old: ReadonlySet<string>
  /** The readers on the open pages. Nobody sees the other envelopes, so no motion runs there. */
  shown: ReadonlySet<string>
  /** Called when all envelopes are at their places. */
  onStill: (() => void) | null
  /** The envelope of a link that is too old is gone. */
  onGone: (id: string) => void
}

/** The envelopes behind the strips of the ledger. Each one slides out of the slit of its strip, and back behind it before the hand takes the strip. */
export class Letters {
  private readonly all = new Map<string, SlidingLetter>()
  private onStill: (() => void) | null = null
  private onGone: (id: string) => void = () => undefined

  /** The envelope of a reader, or `undefined` when nobody has seen one. */
  of(id: string): Letter | undefined {
    return this.all.get(id)
  }

  aim({ readers, old, shown, onStill, onGone }: LettersAim) {
    this.onStill = onStill
    this.onGone = onGone
    for (const id of readers) if (!this.all.has(id)) this.all.set(id, new SlidingLetter())
    for (const [id, letter] of this.all) {
      const isOut = readers.has(id)
      if (!shown.has(id)) letter.jump(isOut)
      else {
        if (old.has(id)) letter.break()
        if (letter.aim(isOut)) playSound('paper')
      }
    }
    for (const id of old) if (!this.all.get(id)?.isBreaking) onGone(id)
  }

  get isMoving(): boolean {
    return this.onStill !== null || [...this.all.values()].some(({ isAtRest }) => !isAtRest)
  }

  /** @returns `true` when an envelope moved */
  step(seconds: number): boolean {
    const moving = [...this.all].filter(([, { isAtRest }]) => !isAtRest)
    const broken = moving.filter(([, { isBreaking }]) => isBreaking)
    for (const [, letter] of moving) letter.step(seconds)
    for (const [id, { isBreaking }] of broken) if (!isBreaking) this.onGone(id)
    if (moving.every(([, { isAtRest }]) => isAtRest)) {
      const { onStill } = this
      this.onStill = null
      onStill?.()
    }
    return moving.length > 0
  }
}
