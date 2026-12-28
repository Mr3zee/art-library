import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRandom, describe, isbnOf, seedsFrom } from '../scale/stress.ts'
import { createFilmRoom, createHeadlessRoom, type HeadlessRoom } from './HeadlessRoom.ts'
import { createPlayer } from './play.ts'
import { FIGURES } from '../src/world/figures/figurePlan.ts'
import type { CartridgeLook } from '../src/world/rooms/films/rowLooks.ts'

const { RoomsSide } = await import('../src/world/figures/RoomsSide.ts')

/** Seed 4 found the lift that came up through an old label, and seed 7 the label that went back through the counter. */
const SEEDS = seedsFrom(process.env['STRESS_SEEDS'], [4, 7])
const ROUNDS = Number(process.env['STRESS_ROUNDS'] ?? 3)
const STEPS = 14
const THINGS = ['item', 'label', 'duster', 'old label'] as const
/** The things in the crate at the start. */
const IN_CRATE = 6
const MOST_REST_SECONDS = 60
/** The hand holds its thing still for at most this time. */
const STILL_SECONDS = 6

/** With an odd seed, no slip is in front of the room, so its shutter can come down. */
const hasShutter = (seed: number) => seed % 2 === 1

type Pick = <Value>(values: readonly Value[]) => Value | undefined

/** What moves by itself, or because of another device, while the reader has something in the hand. */
function moversOf(room: HeadlessRoom, isOfFilms: boolean, random: () => number, pick: Pick, seed: number) {
  const { travels, objects: { friendsSet } } = room.engine
  let added = 0
  const target = () => (random() < 0.5 ? null : pick(room.model.getSnapshot().shelves)?.id ?? null)
  const cartridge = (name: string, look: Partial<CartridgeLook> = {}): CartridgeLook => ({ id: name, name, case: 'blue', isPencil: false, isGray: false, ...look })
  const movers: Record<string, () => Promise<void> | void> = {
    'the cart turns': () => { travels.cart.goTo(Math.floor(random() * 4)) },
    'the cart is driven': () => { travels.cart.drive(random() < 0.5 ? 1 : -1) },
    'the bookcase travels': () => { travels.bookcase.goTo(Math.floor(random() * 4)) },
    'another device adds': async () => {
      if (isOfFilms) await room.addFilmElsewhere(`Elsewhere ${String(added++)}`, target())
      else await room.addElsewhere([isbnOf(600 + added++), isbnOf(600 + added++)], target())
    },
    'another device moves an item': async () => {
      const other = await room.otherHand()
      const { shelves, cart } = other.getSnapshot()
      const itemId = pick([...(shelves[0]?.books ?? []), ...cart.books])?.book.itemId
      if (itemId && itemId !== room.model.getSnapshot().heldItemId) {
        other.pickUp(itemId)
        other.carryOver(cart.id, 0, 5)
        other.drop()
      }
      await room.run(0.2)
      other.close()
    },
  }
  if (hasShutter(seed)) {
    const { engine } = room
    const { id } = engine.description
    let hasAll = false
    // The shutter comes only to a room at rest, so nobody drives the wheel, and the hand holds its thing still for some seconds.
    movers['a room opens or goes'] = async () => {
      travels.cart.drive(0)
      hasAll = !hasAll
      engine.setRow(hasAll ? FIGURES : [id])
      await room.rest(STILL_SECONDS)
      await room.run(1)
    }
  }
  if (friendsSet) {
    movers['the television gets another row'] = () => {
      const friends = ['Ada', 'Ben', 'Cleo', 'Dan', 'Eva', 'Finn', 'Gil'].filter(() => random() < 0.6).map((name) => cartridge(name))
      friendsSet.setRow(cartridge('You', { case: 'you' }), friends, cartridge('+', { case: 'new' }), false)
    }
  }
  return movers
}

/** The reader takes one thing after the other, and carries each one through the whole room while the furniture moves. */
async function play(isOfFilms: boolean, seed: number): Promise<string[]> {
  const count = isOfFilms ? 300 : 400
  const room = await (isOfFilms ? createFilmRoom : createHeadlessRoom)(count, IN_CRATE)
  await room.rest()
  room.removeLastShelf()
  await room.rest()
  if (hasShutter(seed)) {
    const { engine } = room
    const side = new RoomsSide(engine)
    engine.addExtra('rooms', side)
    side.join({ onHere: () => undefined, onAsk: () => undefined, onLeft: () => undefined, onOrder: () => undefined })
    engine.setRow([engine.description.id])
    room.takeSlip()
    await room.rest()
  }
  const random = createRandom(seed)
  const pick: Pick = (values) => values[Math.floor(random() * values.length)]
  const player = createPlayer(room, count, isOfFilms)
  const movers = moversOf(room, isOfFilms, random, pick, seed)
  const problems: string[] = []
  for (let round = 0; round < ROUNDS; round++) {
    const thing = pick(THINGS) ?? 'item'
    const trail: string[] = []
    const check = room.watch()
    const move = async () => {
      const name = pick(Object.keys(movers)) ?? ''
      trail.push(name)
      await movers[name]?.()
    }
    // The hand is on the card of a new thing first, and then the lift comes while it holds another thing.
    if (random() < 0.6) {
      trail.push('the reader adds')
      await player.add(1, random() < 0.5 ? 'cart' : 'shelf')
    }
    const label = pick(room.model.getSnapshot().shelves)
    const from = thing === 'item' ? await player.book(random()) : await player.object(thing === 'label' ? `label ${label?.id ?? ''}` : thing === 'duster' ? 'duster' : 'old-labels')
    if (from) {
      trail.push(`takes: ${thing}`)
      await player.move(from)
      await player.press()
      if (thing === 'duster') await player.release()
      const { bookcase, cart, opening, floor } = room.engine.room
      for (let step = 0; step < STEPS; step++) {
        if (random() < 0.25) await move()
        await player.move(room.screen(bookcase.left + random() * (cart.right - bookcase.left), floor + random() * (opening.top - floor), 0))
        await player.wait(random() * 0.8)
      }
      room.engine.travels.cart.drive(0)
      if (thing !== 'duster') await player.release()
      await player.escape()
    }
    const seconds = await room.rest(MOST_REST_SECONDS)
    problems.push(...describe(count, seed, round, trail, check.stop().collisions))
    if (seconds === Infinity) {
      problems.push(`seed ${String(seed)}, round ${String(round)}: the room doesn't rest; ${trail.join(', ')}`)
      break
    }
  }
  await room.close()
  return problems
}

/** The rounds of `stress.test.ts` don't move the furniture while the hand has a label or the duster. `pnpm test:stress` plays more seeds and longer rounds. */
for (const [name, isOfFilms] of [['books', false], ['films', true]] as const) {
  void test(`furniture that moves and other devices never touch what the hand holds, and the room rests: ${name}`, async () => {
    const problems: string[] = []
    for (const seed of SEEDS) problems.push(...(await play(isOfFilms, seed)))
    assert.deepEqual(problems, [])
  })
}
