/** Random actions of a user at the room, for the stress test in a browser and for the one without a browser. */

export interface Point {
  x: number
  y: number
}

/** Moves the pointer of the user, in CSS pixels, and lets the time go on. */
export interface Player {
  /** A book that is on a board and whole in the window. @param share chooses one of them, from 0 to 1 */
  book: (share: number) => Promise<Point | null>
  object: (name: string) => Promise<Point | null>
  move: (to: Point) => Promise<void>
  press: () => Promise<void>
  release: () => Promise<void>
  wheel: (pixels: number) => Promise<void>
  escape: () => Promise<void>
  failNextChange: () => Promise<void>
  wait: (seconds: number) => Promise<void>
}

/** Numbers from 0 to 1 that are the same for the same seed. */
export function createRandom(seed: number): () => number {
  let state = (seed * 7919) % MODULUS || 1
  return () => {
    state = (state * 48271) % MODULUS
    return state / MODULUS
  }
}

const MODULUS = 2147483647

/** One of a few names, with the share of each. */
const ACTIONS = [
  ['move', 0.4], ['give', 0.2], ['take back', 0.1], ['open', 0.13], ['wheel', 0.07], ['tidy', 0.1],
] as const

/**
 * Plays one round: four to eight actions, most of them before the earlier ones are over.
 *
 * @param haste `1` for a calm user, and near to `0` for one who doesn't wait at all
 * @returns the names of the actions, for the report
 */
export async function playRound(player: Player, random: () => number, haste?: number): Promise<string[]> {
  const pace = haste ?? (random() < 0.5 ? 1 : 0.25)
  const trail: string[] = []
  const click = async (at: Point) => {
    await player.move(at)
    await player.press()
    await player.release()
  }
  const drag = async (from: Point, to: Point) => {
    await player.move(from)
    await player.press()
    const steps = 3 + Math.floor(random() * 10)
    for (let step = 0; step <= steps; step++) {
      await player.move({ x: from.x + 8 + ((to.x - from.x - 8) * step) / steps, y: from.y + 2 + ((to.y - from.y - 2) * step) / steps })
    }
    await player.wait(random() * 0.4 * pace)
    await player.release()
  }
  const count = 4 + Math.floor(random() * 5)
  for (let index = 0; index < count; index++) {
    let left = random()
    const [action] = ACTIONS.find(([, share]) => (left -= share) < 0) ?? ACTIONS[0]
    const from = await player.book(random())
    if (!from) continue
    trail.push(action)
    if (action === 'move') {
      const to = await player.book(random())
      if (random() < 0.3) {
        trail.push('(refused)')
        await player.failNextChange()
      }
      if (to) await drag(from, to)
    } else if (action === 'give') {
      const crate = await player.object('crate')
      if (crate) await drag(from, { x: crate.x, y: crate.y - 60 })
    } else if (action === 'take back') {
      const crate = await player.object('crate')
      if (crate) await click(crate)
    } else if (action === 'open') {
      await click(from)
      await player.wait(random() * 1.5 * pace)
      await player.escape()
      await player.wait(random() * 0.7 * pace)
    } else if (action === 'wheel') {
      await player.move(from)
      await player.wheel(random() < 0.5 ? 240 : -240)
    } else {
      const duster = await player.object('duster')
      if (duster) await click(duster)
      await click(from)
      await player.wait(0.5)
      const tag = await player.object(`tag-${String(Math.floor(random() * 5))}`)
      if (tag) await click(tag)
      else await player.escape()
    }
    await player.wait(random() * 0.9 * pace)
  }
  await player.escape()
  return trail
}

/** The seeds of a run: `STRESS_SEEDS=7` or `STRESS_SEEDS=1-10`. */
export function seedsFrom(text: string | undefined, otherwise: readonly number[]): number[] {
  if (!text) return [...otherwise]
  const [first = 1, last = first] = text.split('-').map(Number)
  return Array.from({ length: last - first + 1 }, (_, index) => first + index)
}

interface Contact { first: string; second: string; depth: number; at: number; samples: number; phases: string; place: readonly number[] }

/** One line for each contact, with all that a person needs to play the round again. */
export const describe = (books: number, seed: number, round: number, trail: readonly string[], contacts: readonly Contact[]) =>
  contacts.map(({ first, second, depth, at, samples, phases, place }) =>
    `library ${String(books)}, seed ${String(seed)}, round ${String(round)}: ${first} | ${second}: ${depth.toFixed(1)} mm at ${at.toFixed(2)} s, ${String(samples)} samples (${phases}) near ${place.join()}; ${trail.join(', ')}`)
