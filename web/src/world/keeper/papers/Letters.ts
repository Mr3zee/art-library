import { tokens } from '../../../design/design.ts'
import { playSound } from '../../../sound/player.ts'
import { Handled } from '../../objects/handled.ts'
import type { Letter } from './letterCorner.ts'

const SLIDE = { duration: (tokens['motion.turn'] / 1000) * 0.4, bounce: 0 }

/** The envelopes behind the strips of the ledger. Each one slides out of the slit of its strip, and back behind it before the hand takes the strip. */
export class Letters {
  private readonly all = new Map<string, Handled>()
  private onStill: (() => void) | null = null

  /** The envelope of a reader, or `undefined` when nobody has seen one. */
  of(id: string): Letter | undefined {
    return this.all.get(id)
  }

  /**
   * @param readers the readers whose envelopes are out
   * @param isSeen the pages are open. Without that, no motion runs
   * @param onStill called when all envelopes are at their places
   */
  aim(readers: ReadonlySet<string>, isSeen: boolean, onStill: (() => void) | null) {
    this.onStill = onStill
    for (const id of readers) if (!this.all.has(id)) this.all.set(id, new Handled(0, 0.002, SLIDE, 0.04))
    for (const [id, letter] of this.all) {
      const goal = Number(readers.has(id))
      if (!isSeen) letter.jump(goal)
      else if (letter.target !== goal) {
        letter.aim(goal)
        playSound('paper')
      }
    }
  }

  get isMoving(): boolean {
    return this.onStill !== null || [...this.all.values()].some(({ isAtRest }) => !isAtRest)
  }

  /** @returns `true` when an envelope moved */
  step(seconds: number): boolean {
    const moving = [...this.all.values()].filter(({ isAtRest }) => !isAtRest)
    for (const letter of moving) letter.step(seconds)
    if (moving.every(({ isAtRest }) => isAtRest)) {
      const { onStill } = this
      this.onStill = null
      onStill?.()
    }
    return moving.length > 0
  }
}
