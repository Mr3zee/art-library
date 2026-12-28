import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Mesh, type Object3D } from 'three'
import { createHeadlessRoom } from './HeadlessRoom.ts'

const { pagesOf } = await import('../src/world/books/spread.ts')

/** Everything below an object. */
function partsOf(root: Object3D): Mesh[] {
  const found: Mesh[] = []
  root.traverse((object) => { if (object instanceof Mesh) found.push(object as Mesh) })
  return found
}

/** Opens the first book with a ribbon, and waits until it is at rest. */
async function openBook() {
  const room = await createHeadlessRoom(0)
  await room.rest()
  const { engine } = room
  const book = engine.field.visible.map(({ place }) => place.book).find(({ ribbon }) => ribbon)
  assert.ok(book)
  const pulled = engine.pulled as unknown as { tail: Mesh | null; card: Object3D; pullRibbon: () => void; openAngle: number }
  engine.open(book)
  /** The length of the ribbon in the fold in each frame, in millimeters. */
  const lengths: number[] = []
  const run = async (seconds: number) => {
    for (let time = 0; time < seconds; time += 1 / 60) {
      await room.run(1 / 60)
      if (pulled.tail) lengths.push(pulled.tail.geometry.getAttribute('bookSize').getY(0))
    }
  }
  await run(5)
  assert.ok(pulled.openAngle > 0.99, 'The book is not open.')
  return { room, book, pulled, lengths, run }
}

void test('the ribbon of an open book falls out to its length, and a pull only swings it, because silk does not stretch', async () => {
  const { room, pulled, lengths, run } = await openBook()
  const whole = lengths.at(-1) ?? 0
  assert.ok(whole > 100, String(whole))
  const longest = Math.max(...lengths)
  assert.ok(longest < whole + 0.5, `${longest.toFixed(1)} mm on its way, and ${whole.toFixed(1)} mm at rest`)
  lengths.length = 0
  pulled.pullRibbon()
  await run(2)
  assert.ok(lengths.length > 60)
  for (const length of lengths) assert.ok(Math.abs(length - whole) < 0.1, `${length.toFixed(1)} mm, and ${whole.toFixed(1)} mm at rest`)
  await room.close()
})

void test('the part of the card in the pocket has no print of the pocket', async () => {
  const { room, book, pulled } = await openBook()
  const { card, pocket } = pagesOf(book)
  const sheet = partsOf(pulled.card).find(({ geometry }) => geometry.hasAttribute('spread')) ?? assert.fail('There is no card.')
  const [spread, position] = [sheet.geometry.getAttribute('spread'), sheet.geometry.getAttribute('position')]
  const printed = Array.from({ length: spread.count }, (_, point) => point).filter((point) => spread.getY(point) > -1000)
  assert.ok(printed.length > 8)
  // The picture of the ink starts at the head of the page, and it has the print of the pocket from the upper edge of the pocket on.
  const lowest = Math.max(...printed.map((point) => spread.getY(point)))
  assert.ok(lowest <= pocket.top + 0.01 && lowest > pocket.top - 0.1, `${lowest.toFixed(2)} mm, and the pocket starts at ${pocket.top.toFixed(2)} mm`)
  for (const point of printed) assert.ok(Math.abs(card.top + card.height - position.getY(point) - spread.getY(point)) < 0.01)
  await room.close()
})
