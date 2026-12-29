import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHeadlessRoom, type HeadlessRoom } from './HeadlessRoom.ts'
import { createPlayer } from './play.ts'

const { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial } = await import('three')
const { SOLID } = await import('../src/world/solidMarks.ts')
const { TurningLeaf } = await import('../src/world/friends/TurningLeaf.ts')
const { leafPapersOf } = await import('../src/world/friends/bookFaces.ts')
const { planBook } = await import('../src/world/friends/bookPlan.ts')
const { drawnOut } = await import('../src/world/papers/drawnOut.ts')
const { SoftSpring } = await import('../src/world/springs.ts')
const { tokens } = await import('../src/design/design.ts')
const { frameRoom } = await import('../src/world/framing.ts')
const { behindBooks, stripDepth, stripRect } = await import('../src/world/papers/stripRect.ts')
const { ADDRESS_BOOK } = await import('../src/world/objects/bookForms.ts')

/** The thickness of a label. */
const PAPER_MM = 0.35

/** Puts a sheet of paper into the room, with its middle at a place. */
function addSheet({ engine }: HeadlessRoom, name: string, width: number, height: number, [x, y, z]: readonly [number, number, number]) {
  const mesh = new Mesh(new BoxGeometry(width, height, PAPER_MM), new MeshBasicMaterial())
  mesh.userData[SOLID] = true
  const group = new Group().add(mesh)
  group.position.set(x, y, z)
  engine.root.add(group)
  engine.extras.set(name, { group, kind: 'mover', dispose: () => undefined })
  return { group, remove: () => {
    engine.extras.delete(name)
    group.removeFromParent()
  } }
}

const touchesOf = (check: ReturnType<HeadlessRoom['watch']>, name: string) => check.stop().collisions.filter(({ first, second }) => first === name || second === name)

void test('a round wheel is round: a book goes past it to the reader from each tray', async () => {
  const room = await createHeadlessRoom(2000)
  const { engine } = room
  // At a tray that isn't a whole turn, the corners of a box around the wheel stand in the way of the books.
  engine.travels.cart.goTo(1)
  await room.rest()
  const books = engine.field.places.filter(({ area, board }) => area === 'cart' && board === 1)
  assert.ok(books.length > 3)
  const check = room.watch()
  for (const { book } of books) {
    engine.open(book)
    await room.run(0.9)
    engine.close()
    assert.notEqual(await room.rest(), Infinity)
  }
  assert.deepEqual(check.stop().collisions, [])
  await room.close()
})

/** The ring comes so many times faster in the test of the samples. */
const FAST = 3

void test('the ring of old labels never comes down through a waiting label unseen', async () => {
  const room = await createHeadlessRoom(0)
  const { engine } = room
  await room.rest()
  room.removeLastShelf()
  await room.rest()
  const ring = engine.objects.oldLabels
  const { x, y, z } = ring.place
  // In one sample, the ring can go from the front of the label to its back. So the label is at 20 depths. At most of them, this happens.
  let count = 0
  for (let step = 0; step < 20; step++) {
    const label = addSheet(room, 'label', 93, 14.4, [x, y, z + 1 + step * 3])
    const check = room.watch()
    const there = Reflect.get(ring, 'there') as { jump: (value: number) => void; aim: (value: number) => void; pace: number }
    // The ring itself is slow enough for the samples. A faster one goes from the front of the label to its back in one sample.
    there.pace = FAST
    there.jump(0)
    there.aim(1)
    engine.motor.start(Reflect.get(ring, 'step') as (seconds: number) => boolean)
    assert.notEqual(await room.rest(), Infinity)
    const [touch] = touchesOf(check, 'label')
    assert.ok(touch, `The label is ${String(1 + step * 3)} mm in front of its place.`)
    if (touch.isThrough) count++
    label.remove()
  }
  assert.ok(count > 10, `The ring went through the label in one sample at ${String(count)} depths.`)
  await room.close()
})

for (const [words, depth, isIn] of [['in one plane', 0, true], ['on each other', PAPER_MM, false]] as const) {
  void test(`two sheets of paper that move ${words} ${isIn ? 'go through each other' : 'only touch'}`, async () => {
    const room = await createHeadlessRoom(0)
    await room.rest()
    const place = [500, 300, 700] as const
    const [still, slides] = [addSheet(room, 'still', 100, 60, place), addSheet(room, 'slides', 100, 60, [place[0] - 150, place[1], place[2] + depth])]
    const check = room.watch()
    for (let count = 0; count < 60; count++) {
      slides.group.position.x += 2
      room.engine.tick(1 / 60)
    }
    assert.equal(touchesOf(check, 'still').length, isIn ? 1 : 0)
    for (const { remove } of [still, slides]) remove()
    await room.close()
  })
}

void test('the check sees a fast sheet that cuts another thing only in the middle of its turn, and not one that passes near it', async () => {
  const room = await createHeadlessRoom(0)
  const { engine } = room
  await room.rest()
  const HEIGHT = 130
  const [x, y, z] = [500, 300, 700] as const
  /** The sheet turns around its middle, and its edge comes to the still thing above it only when it stands upright. */
  const touches = (air: number, start: number) => {
    const turning = addSheet(room, 'turning', 100, HEIGHT, [x, y, z])
    const still = addSheet(room, 'still', 100, 40, [x, y + HEIGHT / 2 + 20 + air, z])
    still.group.scale.z = 20 / PAPER_MM
    let angle = -1.2 + start
    // It gets faster, as each thing in the room does, up to about 40 degrees in one step of the check.
    const turn = (seconds: number) => {
      angle += Math.min(1, Math.max(0.02, (angle + 1.3) * 1.2)) * 84 * seconds
      turning.group.rotation.x = Math.min(1.2, angle)
      return angle < 1.2
    }
    turning.group.rotation.x = angle
    const check = room.watch()
    engine.motor.start(turn)
    for (let count = 0; count < 30; count++) engine.tick(1 / 60)
    const found = touchesOf(check, 'still').length
    for (const { remove } of [turning, still]) remove()
    return found
  }
  for (let start = 0; start < 0.1; start += 0.01) {
    assert.equal(touches(-3, start), 1, `The sheet cuts 3 mm of the still thing, start ${start.toFixed(2)}.`)
    assert.equal(touches(1, start), 0, `The sheet has 1 mm of air, start ${start.toFixed(2)}.`)
  }
  await room.close()
})

void test('the strip of the crate goes home over a case without a touch, and the check finds a case that is 3 mm too high', async () => {
  const room = await createHeadlessRoom(0)
  const { engine } = room
  await room.rest()
  const [height, over, x] = [130, 309.7, 500]
  const drawn = { height, from: { x, y: 54.8, z: -116.6 }, to: { x, y: 396, z: 1189 }, over, under: { y: over + 90, z: -2 }, free: 357, eye: { x, z: 3000 } }
  const touches = (top: number, first: number) => {
    const strip = addSheet(room, 'strip', 160, height, [x, 0, 0])
    const thing = addSheet(room, 'case', 110, 200, [x, top - 100, -23])
    thing.group.scale.z = 186 / PAPER_MM
    const way = new SoftSpring(1, 0.0006, { duration: 0.55, bounce: 0.16 }, tokens['motion.take'])
    way.aim(0)
    // Without its soft start, the strip turns much faster than in the room.
    way.takeAtOnce()
    const place = () => {
      const { y, z, tilt } = drawnOut(drawn, way.value)
      strip.group.position.set(x, y, z)
      strip.group.rotation.x = tilt
    }
    const step = (seconds: number) => {
      const isMoving = way.step(seconds)
      place()
      return isMoving
    }
    place()
    // The samples are at other places of the way each time.
    way.step(first)
    const check = room.watch()
    engine.motor.start(step)
    for (let count = 0; count < 90; count++) engine.tick(1 / 60)
    const found = touchesOf(check, 'case').filter(({ first, second }) => [first, second].includes('strip'))
    for (const { remove } of [strip, thing]) remove()
    return found.map(({ depth }) => depth)
  }
  for (let first = 0; first < 1 / 120; first += 1 / 1200) {
    assert.deepEqual(touches(over - 3, first), [], `The case has 3 mm of air, start ${first.toFixed(4)}.`)
    assert.ok((touches(over + 3, first)[0] ?? 0) > 1.5, `The case is 3 mm too high, start ${first.toFixed(4)}.`)
  }
  await room.close()
})

void test('the strip of a raised book goes home while the book goes back, and it touches nothing', async () => {
  const unit = tokens['size.slip-grain']
  const room = await createHeadlessRoom(300, 1)
  const { engine } = room
  room.takeSlip()
  await room.rest()
  const player = createPlayer(room, 300)
  const book = await player.crated(0) ?? assert.fail()
  await player.move(book)
  await player.press()
  await player.release()
  await room.run(0.05)
  const { itemId } = engine.field.visible.find(({ mode }) => mode === 'crate')?.place.book ?? assert.fail()
  const top = Math.min(...engine.field.inCrate.flat().map(({ x, y, z }) => engine.project(x, y, z).y))
  const { min, max } = engine.objects.crate.hotspot.box
  const [left, right] = [engine.project(min.x, max.y, max.z).x, engine.project(max.x, max.y, max.z).x]
  const rect = stripRect(innerWidth, innerHeight, { left, top, width: right - left, height: innerHeight - top })
  const z = stripDepth(frameRoom(innerWidth, innerHeight, engine.room, tokens))
  const sheet = new Mesh(new BoxGeometry(rect.width / unit, rect.height / unit, 0.2))
  sheet.castShadow = true
  const element = document.createElement('div')
  element.className = 'crate-strip'
  const strip = engine.papers.add({ element, rect, unit, z, home: () => behindBooks(engine, itemId, rect, z, top), parts: [sheet], dispose: () => undefined })
  strip.open()
  assert.notEqual(await room.rest(), Infinity)
  const check = room.watch()
  room.strip('take back')
  strip.close(() => { engine.papers.remove(strip) })
  await room.run(3)
  const touches = touchesOf(check, 'paper crate-strip').filter(({ first, second }) => [first, second].some((name) => name.startsWith('book ')))
  assert.deepEqual(touches, [])
  await room.close()
})

void test('the check sees a leaf of the address book that turns into a letter', async () => {
  const room = await createHeadlessRoom(0)
  const { engine } = room
  await room.rest()
  const book = engine.objects.addressBook ?? assert.fail()
  book.setPlan(planBook(innerWidth, innerHeight))
  const turn = async (letterZ: number) => {
    book.setPages({ left: null, right: null }, new TurningLeaf(ADDRESS_BOOK, leafPapersOf({ left: null, right: null, front: null, back: null }), engine.materials.bookPaper), 0.5)
    book.open()
    await room.rest()
    const { x, y } = room.engine.rig.view
    const letter = addSheet(room, 'letter', 160, 200, [x, y, letterZ])
    const check = room.watch()
    book.turnLeaf(true, 0.5, () => undefined)
    let top = -Infinity
    for (let time = 0; time < 3; time += 1 / 60) {
      await room.run(1 / 60)
      const leaf = (Reflect.get(book, 'bound') as { leaf: { mesh: InstanceType<typeof Mesh> } | null }).leaf?.mesh
      if (!leaf) continue
      top = Math.max(top, new Box3().setFromObject(leaf, true).max.z)
    }
    letter.remove()
    return { top, touches: touchesOf(check, 'letter') }
  }
  const { top } = await turn(2000)
  const [near, far] = [await turn(top - 40), await turn(top + 2)]
  assert.deepEqual(near.touches.map(({ first, second }) => [first, second]), [['addressBook', 'letter']])
  assert.deepEqual(far.touches, [])
  await room.close()
})
