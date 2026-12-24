/**
 * The real waits of the first load, with their usual share of its time in percent:
 * - `script`: the first script of the app runs.
 * - `scene`: the code of the room is there, with three.js and the Kotlin package.
 * - `room`: WebGL has all shaders, and the empty room is drawn.
 * - `fonts`: the fonts are ready.
 * - `session`: the server said who the reader is.
 * - `library`: the books are there.
 */
export const STAGES = { script: 10, scene: 35, room: 25, fonts: 10, session: 5, library: 15 } as const

export type Stage = keyof typeof STAGES

/** A page that is ready so soon after its first paint has a fast lift. */
const FAST_LOAD_MS = 300

/**
 * Adds the shares of the stages. The stages can end in any order, and the sum never becomes smaller.
 *
 * @param show gets each new sum, from 0 to 1
 */
export function createProgress(show: (share: number) => void) {
  const reached = new Set<Stage>()
  const sums: number[] = []
  const add = (share: number) => {
    if (share === sums.at(-1)) return
    sums.push(share)
    show(share)
  }
  let isDone = false
  return {
    /** All sums so far, for the tests. */
    sums: sums as readonly number[],
    reach: (stage: Stage) => {
      if (isDone || reached.has(stage)) return
      reached.add(stage)
      add([...reached].reduce((sum, each) => sum + STAGES[each], 0) / 100)
    },
    /** The room can open. A stage that didn't come isn't necessary, for example the books of a reader who isn't signed in. */
    finish: () => {
      if (isDone) return
      isDone = true
      add(1)
    },
  }
}

/** @param firstPaintAt the time of the first paint, or `null` when the page has none yet */
export function isFastLoad(readyAt: number, firstPaintAt: number | null): boolean {
  return firstPaintAt === null || readyAt - firstPaintAt < FAST_LOAD_MS
}
