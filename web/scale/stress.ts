/** Random actions of a user at the room, for the stress test in a browser and for the one without a browser. */

export interface Point {
  x: number
  y: number
}

/** Moves the pointer of the user, in CSS pixels, and lets the time go on. */
export interface Player {
  /** A book that is on a board and whole in the window. @param share chooses one of them, from 0 to 1 */
  book: (share: number) => Promise<Point | null>
  /** The head of a book in the crate. @param share chooses one of them, from 0 to 1 */
  crated: (share: number) => Promise<Point | null>
  /** Presses the words on the strip of the raised book: back to its shelf, or open. Without a strip, nothing happens. */
  strip: (word: 'take back' | 'open') => Promise<void>
  object: (name: string) => Promise<Point | null>
  move: (to: Point) => Promise<void>
  press: () => Promise<void>
  release: () => Promise<void>
  wheel: (pixels: number) => Promise<void>
  /** A right click at the pointer: the item there gets its next position. */
  turn: () => Promise<void>
  escape: () => Promise<void>
  failNextChange: () => Promise<void>
  /** Adds new books from a drawer: one with the card of one book, more of them as a list. */
  add: (count: number, to: 'cart' | 'shelf') => Promise<void>
  /** The bell of the front desk: the desk comes, or it goes away. */
  ring: () => Promise<void>
  /** The reader signs out, and then the same reader signs in again. @param isFast before the shelves of the last one are gone */
  changeReader: (isFast: boolean) => Promise<void>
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
  ['move', 0.2], ['turn', 0.09], ['give', 0.14], ['take back', 0.04], ['carry out', 0.04], ['read crated', 0.015], ['empty', 0.025], ['open', 0.09], ['wheel', 0.04], ['tidy', 0.08], ['add', 0.09], ['add a list', 0.03], ['rest', 0.05], ['desk', 0.05], ['sign out', 0.02],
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
    } else if (action === 'take back' || action === 'read crated') {
      const crated = await player.crated(random())
      if (crated) await click(crated)
      await player.wait(random() * 0.5 * pace)
      await player.strip(action === 'take back' ? 'take back' : 'open')
      if (action === 'take back') continue
      await player.wait(random() * 1.5 * pace)
      await player.escape()
    } else if (action === 'carry out') {
      const crated = await player.crated(random())
      if (crated) await drag(crated, random() < 0.8 ? from : { x: crated.x, y: crated.y - 40 })
    } else if (action === 'empty') {
      const ring = await player.object('crate-ring')
      if (ring) await click(ring)
      await player.wait(random() * 1.2)
      if (ring && random() < 0.8) await click(ring)
      else await player.escape()
    } else if (action === 'open') {
      await click(from)
      await player.wait(random() * 1.5 * pace)
      await player.escape()
      await player.wait(random() * 0.7 * pace)
    } else if (action === 'add') {
      await player.add(1, random() < 0.5 ? 'cart' : 'shelf')
    } else if (action === 'add a list') {
      await player.add(3 + Math.floor(random() * 5), random() < 0.5 ? 'cart' : 'shelf')
    } else if (action === 'rest') {
      await player.wait(0.1)
    } else if (action === 'desk') {
      await player.ring()
      await player.wait(random() * 1.5 * pace)
      await player.ring()
    } else if (action === 'sign out') {
      await player.changeReader(random() < 0.5)
    } else if (action === 'turn') {
      await player.move(from)
      // One click after the other goes through the positions, and the second one can come in the middle of a motion.
      for (let times = 1 + Math.floor(random() * 3); times > 0; times--) {
        await player.turn()
        await player.wait(random() * 0.8 * pace)
      }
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
      // The books of the shelf are on their way to their new places when the desk comes, or when the reader leaves.
      const next = tag ? random() : 1
      if (next < 0.2) {
        trail.push('(sign out)')
        await player.wait(random() * pace)
        await player.changeReader(random() < 0.5)
      } else if (next < 0.4) {
        trail.push('(desk)')
        await player.ring()
        await player.wait(random() * pace)
        await player.ring()
      }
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

/** The books that the catalog knows and the small library doesn't have. */
const NEW_ISBNS = [
  '9780140328721', '9780142410370', '9780156012195', '9780064404990', '9780747532699', '9780439023481', '9780141439471',
  '9780141439846', '9780141439570', '9780140449136', '9780140268867', '9780140275360', '9780385333849', '9780345342966',
  '9780143039433', '9780684801223', '9780141182803', '9780812550702', '9780345404473', '9780156030083',
]
/** An ISBN of a book that only the lookup of a large library finds. */
export function isbnOf(number: number) {
  const digits = `9798${String(number).padStart(8, '0')}`
  const sum = Array.from(digits).reduce((all, digit, index) => all + Number(digit) * (index % 2 === 0 ? 1 : 3), 0)
  return `${digits}${String((10 - (sum % 10)) % 10)}`
}

/** @param after the number of the books that the user added before */
export const newIsbns = (books: number, after: number, count: number) =>
  Array.from({ length: count }, (_, index) => (books > 0 ? isbnOf(after + index) : NEW_ISBNS[(after + index) % NEW_ISBNS.length] ?? ''))

interface Contact { first: string; second: string; depth: number; at: number; samples: number; phases: string; place: readonly number[] }

/** One line for each contact, with all that a person needs to play the round again. */
export const describe = (books: number, seed: number, round: number, trail: readonly string[], contacts: readonly Contact[]) =>
  contacts.map(({ first, second, depth, at, samples, phases, place }) =>
    `library ${String(books)}, seed ${String(seed)}, round ${String(round)}: ${first} | ${second}: ${depth.toFixed(1)} mm at ${at.toFixed(2)} s, ${String(samples)} samples (${phases}) near ${place.join()}; ${trail.join(', ')}`)
