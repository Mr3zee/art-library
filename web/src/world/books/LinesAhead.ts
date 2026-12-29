import type { BookView } from 'art-library-client'

/** The work comes in parts of this time. An input waits for the end of a part, and the last spine of a part can need 20 ms on a slow computer. */
const PART_MS = 4
/** A part sends this many pictures to the graphics card at the most, together less than half of the budget of a frame (`textureBytes` in `scale/recorder.ts`). */
const MOST_PICTURES = 4
/** The pause after each part without `requestIdleCallback`, as in Safari. */
const PAUSE_MS = 30
/** On a computer that is always busy, a part comes after this time also without a pause. Otherwise the next travel would find boards without texts. */
const LONGEST_WAIT_MS = 200

/**
 * Draws the texts next to the view, and finds the lines of the spines on the next boards, while the room is at rest and the browser has nothing else to do. A spine needs up to
 * a millisecond for that on a fast computer, so a travel through new shelves has less work in its frames. It ends when all lines are known.
 */
export class LinesAhead {
  private readonly context = document.createElement('canvas').getContext('2d')
  private books: BookView[] = []
  private cancel: (() => void) | null = null
  private readonly isMoving: () => boolean
  private readonly chores: (() => void)[]
  private readonly send: () => boolean
  private readonly paint: (end: number) => boolean
  private readonly plan: (context: CanvasRenderingContext2D, book: BookView) => void

  /**
   * @param isMoving a motion has started, also when its first frame is still to come
   * @param chores work that a first motion needs one time. It comes before the lines.
   * @param send gives one picture to the graphics card, and returns `false` when it has all of them. A picture can be large, so each one has a part for itself.
   * @param paint draws texts of the boards next to the view until the time `end`, and returns `false` when none is missing
   * @param plan finds the lines of one book
   */
  constructor(isMoving: () => boolean, chores: (() => void)[], send: () => boolean, paint: (end: number) => boolean, plan: (context: CanvasRenderingContext2D, book: BookView) => void) {
    this.isMoving = isMoving
    this.chores = chores
    this.send = send
    this.paint = paint
    this.plan = plan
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
      const id = requestIdleCallback(() => { this.work() }, { timeout: LONGEST_WAIT_MS })
      return () => { cancelIdleCallback(id) }
    }
    const id = setTimeout(() => { this.work() }, PAUSE_MS)
    return () => { clearTimeout(id) }
  }

  private work() {
    this.cancel = null
    const { context } = this
    // The first frame after a press can be late. It would get the pictures of each part before it. The room starts the work again at its next rest.
    if (!context || this.isMoving()) return
    if (this.send()) {
      this.cancel = this.wait()
      return
    }
    const end = performance.now() + PART_MS
    for (let pictures = 0; pictures < MOST_PICTURES && performance.now() < end; ) {
      const chore = this.chores.shift()
      if (chore) {
        chore()
        continue
      }
      if (this.paint(end)) {
        pictures++
        continue
      }
      const book = this.books.pop()
      if (!book) return
      this.plan(context, book)
    }
    this.cancel = this.wait()
  }
}
