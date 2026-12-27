import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHeadlessRoom } from './HeadlessRoom.ts'

const { Box3 } = await import('three')
const { frameRoom } = await import('../src/world/framing.ts')
const { tokens } = await import('../src/design/design.ts')
const { CardPile, placePile } = await import('../src/world/papers/CardPile.ts')
const { CardSheet } = await import('../src/world/papers/CardSheet3D.ts')
const { DEPTH, placeCard } = await import('../src/world/papers/catalogRect.ts')
const { standIn, UNIT } = await import('../src/world/papers/standIn.ts')

const DRAWER = 2
const BOOKS = 20

void test('the pile of a list comes and goes in front of its card', async () => {
  const room = await createHeadlessRoom(0)
  const { engine } = room
  await room.rest()
  engine.objects.drawers.open([DRAWER])
  await room.rest()
  const place = placeCard(frameRoom(innerWidth, innerHeight, engine.room, tokens), engine.room, DRAWER, false, null)
  const { rect, tilt } = place
  const element = (className: string) => Object.assign(document.createElement('div'), { className }) as HTMLElement
  const sheet = new CardSheet(engine.materials, { width: rect.width / UNIT, height: rect.height / UNIT, tilt })
  sheet.setThread((place.drawerX - rect.left - rect.width / 2) / UNIT)
  const card = engine.papers.add({ element: element('paper catalog-card'), rect, unit: UNIT, z: DEPTH.list, ...sheet.parts, ...standIn(engine, DRAWER, place), home: () => standIn(engine, DRAWER, place).home(engine) })
  card.open()
  await room.rest()
  assert.ok(card.isOut)

  const cards = placePile(engine, DRAWER, place)
  const made = new CardPile(engine.materials, engine.motor, cards.rect.width / UNIT, cards.rect.height / UNIT, () => undefined)
  const pile = engine.papers.add({ element: element('paper catalog-pile'), unit: UNIT, ...cards, ...made.parts, tilt, home: () => cards.home(engine) })
  // The check of the collisions leaves out threads, because they bend.
  engine.root.updateMatrixWorld()
  const thread = new Box3().setFromObject(card.group.children.at(-1) ?? card.group)
  assert.ok(thread.max.z > DEPTH.list + 5)
  assert.ok(cards.home(engine).z > thread.max.z)
  const check = room.watch()
  made.fill(BOOKS, BOOKS, true)
  pile.open()
  await room.rest()
  assert.ok(pile.isOut)
  assert.equal(made.mesh.count, BOOKS)
  let isGone = false
  pile.close(() => { isGone = true })
  await room.rest()
  assert.ok(isGone)
  const { collisions, samples } = check.stop()
  assert.ok(samples > 60)
  assert.deepEqual(collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [])
  await room.close()
})
