import { createRandom, describe, newIsbns, playRound, type Player } from '../scale/stress.ts'
import { createFilmRoom, createHeadlessRoom, type HeadlessRoom } from './HeadlessRoom.ts'

const [WIDTH, HEIGHT] = [1150, 650]
/** The books at the edge of the window are hard to press. */
const EDGE = 6

export function createPlayer(room: HeadlessRoom, books: number, isOfFilms = false): Player {
  let count = 0
  const { engine } = room
  let at = { x: 0, y: 0 }
  let isDown = false
  return {
    book: (share) => {
      const points = engine.field.visible
        .filter(({ mode, isAway }) => mode === 'shelf' && !isAway)
        .map(({ front, place }) => ({ ...room.screen((front.left + front.right) / 2, (front.bottom + front.top) / 2, engine.field.ledgeOf(place).z), half: (front.top - front.bottom) / 2 }))
        .filter(({ x, y, half }) => x > EDGE && x < WIDTH - EDGE && y - half > 0 && y + half < HEIGHT)
      return Promise.resolve(points[Math.floor(share * points.length)] ?? null)
    },
    crated: (share) => {
      const points = engine.field.visible
        .filter(({ mode, isAway, isKept }) => mode === 'crate' && isKept && !isAway)
        .map(({ place: { book }, pose }) => room.screen(pose.x - book.heightMm * Math.sin(pose.lean) + book.thicknessMm / 2, pose.y + book.heightMm - 12, pose.z))
      return Promise.resolve(points[Math.floor(share * points.length)] ?? null)
    },
    strip: async (word) => {
      room.strip(word)
      await room.run(0.05)
    },
    object: (name) => {
      const box = (name === 'crate' ? engine.objects.crate.hotspot : engine.itemOf(name)?.hotspot())?.box
      return Promise.resolve(box ? room.screen((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.max.z) : null)
    },
    move: async (to) => {
      at = to
      room.send('pointermove', at.x, at.y, { buttons: isDown ? 1 : 0 })
      await room.run(0.02)
    },
    press: async () => {
      isDown = true
      room.send('pointerdown', at.x, at.y)
      await room.run(0.03)
    },
    release: async () => {
      isDown = false
      room.send('pointerup', at.x, at.y)
      await room.run(0.02)
    },
    wheel: async (pixels) => {
      room.send('wheel', at.x, at.y, { deltaX: 0, deltaY: pixels, deltaMode: 0, shiftKey: false })
      await room.run(0.02)
    },
    escape: async () => {
      room.escape()
      await room.run(0.05)
    },
    turn: async () => {
      room.send('contextmenu', at.x, at.y)
      await room.run(0.02)
    },
    failNextChange: () => {
      room.failNextChange()
      return Promise.resolve()
    },
    add: async (number, to) => {
      const isbns = newIsbns(books, count, number)
      const first = count
      count += number
      const { shelves, cart } = room.model.getSnapshot()
      const rowId = to === 'cart' ? cart.id : (shelves[count % Math.min(shelves.length, 3)]?.id ?? cart.id)
      // The films have no list. A film, a short series, and a series with a long case take turns.
      if (isOfFilms) await room.addFilm(`New item ${String(first)}`, [0, 3, 0, 20][first % 4] ?? 0, to === 'cart' ? null : rowId)
      else if (number > 1) await room.addList(isbns, rowId)
      else await room.addBook(isbns[0] ?? '', to === 'cart' ? null : rowId)
      await room.run(0.1)
    },
    ring: async () => {
      room.ring()
      await room.run(0.05)
    },
    changeReader: (isFast) => room.changeReader(isFast),
    wait: (seconds) => room.run(seconds),
  }
}

/** The room rests this many seconds after the last action at the latest. The longest measured way takes 13 s. */
const MOST_REST_SECONDS = 30

export interface StressOptions {
  books: number
  seed: number
  rounds: number
  haste?: number
  /** Plays in the room of the films. */
  isOfFilms?: boolean
  /** Changes the room before the first round. */
  change?: (room: HeadlessRoom) => void
}

/**
 * Plays rounds of random actions in a room without a browser. The same options give the same result on each machine.
 *
 * @returns a line for each contact and for a room that doesn't come to rest in time, and the longest time to the rest in seconds
 */
export async function playRounds({ books, seed, rounds, haste, isOfFilms = false, change }: StressOptions): Promise<{ problems: string[]; longest: number }> {
  const room = await (isOfFilms ? createFilmRoom(books) : createHeadlessRoom(books))
  const player = createPlayer(room, books, isOfFilms)
  const random = createRandom(seed)
  const problems: string[] = []
  let longest = 0
  await room.rest()
  change?.(room)
  for (let round = 0; round < rounds; round++) {
    const check = room.watch()
    const trail = await playRound(player, random, haste)
    await player.escape()
    const seconds = await room.rest(MOST_REST_SECONDS)
    problems.push(...describe(books, seed, round, trail, check.stop().collisions))
    longest = Math.max(longest, seconds)
    if (seconds === Infinity) {
      const waiting = waitingBooks(room)
      problems.push(`library ${String(books)}, seed ${String(seed)}, round ${String(round)}: the room moves for more than ${String(MOST_REST_SECONDS)} s (${waiting}); ${trail.join(', ')}`)
      break
    }
  }
  await room.close()
  return { problems, longest }
}

const waitingBooks = ({ engine: { field } }: HeadlessRoom) =>
  field.visible.filter(({ mode }) => mode !== 'shelf').map(({ place, phase }) => `${place.book.title.slice(0, 20)}: ${phase}`).join('; ')
