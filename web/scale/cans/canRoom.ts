import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Place } from '../../src/world/books/Actor.ts'
import { AREAS } from '../../src/world/books/Boards.ts'
import type { ItemField } from '../../src/world/books/ItemField.ts'
import type { ItemKind, Position } from '../../src/world/books/itemKind.ts'
import { spaceOf, type Unit } from '../../src/world/books/positions.ts'
import type { Sides } from '../../src/world/books/rowSpace.ts'
import type { Engine } from '../../src/world/Engine.ts'
import { packNormals } from '../../src/world/objects/roundedMolding.ts'
import { SolidBuilder } from '../../src/world/objects/SolidBuilder.ts'
import type { RoomDescription } from '../../src/world/rooms/RoomDescription.ts'
import type { Room } from '../../src/world/room.ts'
import { createCans } from './canKind.ts'

/** The groove for the standing cans: two strips of wood on each board. */
const STRIPS = [{ front: -9, back: -74 }, { front: -122, back: -198 }]
const STRIP_MM = 3
/** The space between two things on a board. */
const GAP_MM = 0.4

function strips(sides: readonly Sides[], rows: number, { row, plank }: Room) {
  const wood = new SolidBuilder()
  for (const { left, right } of sides) for (let board = 0; board < rows; board++) for (const { front, back } of STRIPS) {
    wood.block({ x: left + 0.5, y: -(board + 1) * row + plank, z: back, width: right - left - 1, height: STRIP_MM, depth: front - back, bevel: 0.3, grain: 'x', seed: 17 + board })
  }
  return wood.build()
}

/** What the tests want of an item. Items with the same stack that follow each other lie on each other, the first one below. */
interface Wanted { position: Position; stack?: string }

/**
 * A room with cans on its boards that also lie and show their fronts, only for the tests. The records and their order come from the client. The places
 * come from here, so a test can bring each item into each position without a change of the library.
 *
 * @param first the room of the books, which gets the cans of the tests, or the room of the films, which keeps its own cans
 */
export function createCanRoom(first: RoomDescription) {
  const wanted = new Map<string, Wanted>()
  /** The items that go to a place right after another one, by their IDs. */
  const after = new Map<string, string>()

  const layOutPart = (places: readonly Place[], { left, right }: Sides, field: ItemField): Place[] => {
    let x = left
    const units: { places: Place[]; stack?: string }[] = []
    const order = [...places]
    for (const [itemId, before] of after) {
      const at = order.findIndex(({ book }) => book.itemId === itemId)
      if (at < 0 || !order.some(({ book }) => book.itemId === before)) continue
      const moved = order.splice(at, 1)
      order.splice(order.findIndex(({ book }) => book.itemId === before) + 1, 0, ...moved)
    }
    for (const place of order) {
      const { position = 'standing', stack } = wanted.get(place.book.itemId) ?? {}
      const last = units.at(-1)
      const next: Place = { book: place.book, placed: { leanDegrees: 0 }, row: place.row, area: place.area, board: place.board, x: 0, position }
      if (stack !== undefined && last?.stack === stack) last.places.push(next)
      else units.push({ places: [next], ...(stack !== undefined && { stack }) })
    }
    return units.flatMap(({ places: items, stack }) => {
      let below = 0
      const start = x
      const placed = items.map((item): Place => {
        const unit: Place = { ...item, x: start, ...(stack !== undefined && { stack: { id: stack, below } }) }
        below += field.sizeOf(item.book).thickness
        return unit
      })
      x += Math.max(...placed.map((unit: Unit) => spaceOf(field.kind, unit).width)) + GAP_MM
      // The cans that have no space aren't in this library.
      return x <= right ? placed : []
    })
  }

  const prepare = (field: ItemField) => {
    const { bays, cart } = room
    const sidesOf = { bookcase: bays, cart: [{ left: cart.boardLeft, right: cart.boardLeft + cart.boardWidth }] }
    const layOut = <T extends { boards: Record<Place['area'], Place[][]> }>(change: T): T => ({
      ...change,
      boards: Object.fromEntries(AREAS.map((area) => [area, change.boards[area].map((places) => sidesOf[area].flatMap((sides, index) => {
        const next = sidesOf[area][index + 1]
        const part = places.filter(({ x }) => x >= sides.left - 1 && (!next || x < next.left - 1)).sort((a, b) => a.x - b.x)
        return layOutPart(part, sides, field)
      }))])),
    })
    const [arrange, canArrange, stopsOf] = [field.arrange.bind(field), field.canArrange.bind(field), field.stopsOf.bind(field)]
    Object.assign(field, {
      arrange: (change: Parameters<typeof arrange>[0], density: number) => { arrange(layOut(change), density) },
      canArrange: (change: Parameters<typeof canArrange>[0]) => canArrange(layOut(change)),
      stopsOf: (change: Parameters<typeof stopsOf>[0]) => stopsOf(layOut(change)),
    } satisfies Partial<ItemField>)
  }
  const ownsCans = first.items.opensAs === 'film'
  const items: ItemKind = ownsCans
    ? { ...first.items, create: (parts) => { const all = first.items.create(parts); prepare(all.field); return all } }
    : createCans((field) => {
      prepare(field)
      // A can that has space again is new for the field, and the platform of the books has no groove for it. So it comes from the front.
      field.useLift = () => undefined
    })

  let room: Room
  const { furniture } = first
  const description: RoomDescription = {
    ...first,
    id: 'test cans',
    items,
    layout: (...all) => (room = first.layout(...all)),
    // The cabinet of the films has its groove already.
    furniture: ownsCans ? furniture : {
      ...furniture,
      boards: (own, rows, tokens) => mergeBoards([furniture.boards(own, rows, tokens), packNormals(strips(own.bays, rows, own))]),
    },
  }
  return {
    description,
    /** Changes the positions of some cans. The room then moves them there. */
    put: (engine: Engine, changes: Readonly<Record<string, Wanted & { after?: string }>>) => {
      for (const [itemId, { after: before, ...want }] of Object.entries(changes)) {
        wanted.set(itemId, want)
        if (before !== undefined) after.set(itemId, before)
      }
      const view = Reflect.get(engine, 'view') as Parameters<Engine['arrange']>[0]
      engine.arrange(view)
    },
  }
}

/** The collision check finds each piece by its range in the geometry. */
function mergeBoards(all: ReturnType<SolidBuilder['build']>[]) {
  const merged = mergeGeometries(all)
  let start = 0
  merged.userData['parts'] = all.flatMap((geometry) => {
    const from = start
    start += geometry.getAttribute('position').count
    return (geometry.userData['parts'] as { start: number; end: number }[]).map((part) => ({ ...part, start: part.start + from, end: part.end + from }))
  })
  for (const geometry of all) geometry.dispose()
  return merged
}
