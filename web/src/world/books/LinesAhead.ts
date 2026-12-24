import type { BookView } from 'art-library-client'
import { planSpine } from './paintSpine.ts'

/** Without `requestIdleCallback`, as in Safari, the work comes in parts of this time, with a pause after each one. */
const PART_MS = 4
const PAUSE_MS = 30

/**
 * Finds the lines of the spines on the next boards while the room is at rest and the browser has nothing else to do. A spine needs up to
 * a millisecond for that on a fast computer, so a travel through new shelves has less work in its frames. It ends when all lines are known.
 */
export class LinesAhead {
  private readonly context = document.createElement('canvas').getContext('2d')
  private books: BookView[] = []
  private cancel: (() => void) | null = null
  private readonly chores: (() => void)[]

  /** @param chores work that a first motion needs one time. It comes before the lines. */
  constructor(chores: (() => void)[]) {
    this.chores = chores
  }

  /** @param books the books in the order in which the reader can come to them */
  start(books: BookView[]) {
    this.books = books.reverse()
    this.cancel ??= this.wait()
  }

  /** Something moves, so the time belongs to its frames. */
  stop() {
    this.cancel?.()
    this.cancel = null
    this.books = []
  }

  private wait(): () => void {
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback((deadline) => { this.work(() => deadline.timeRemaining() > 1) })
      return () => { cancelIdleCallback(id) }
    }
    const id = setTimeout(() => {
      const end = performance.now() + PART_MS
      this.work(() => performance.now() < end)
    }, PAUSE_MS)
    return () => { clearTimeout(id) }
  }

  private work(hasTime: () => boolean) {
    this.cancel = null
    const { context } = this
    if (!context) return
    while (hasTime()) {
      const chore = this.chores.shift()
      if (chore) {
        chore()
        continue
      }
      const book = this.books.pop()
      if (!book) return
      planSpine(context, book)
    }
    this.cancel = this.wait()
  }
}
