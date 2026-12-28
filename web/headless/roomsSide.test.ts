import './fakeBrowser.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BufferAttribute } from 'three'
import type { FigureName } from '../src/world/figures/figurePlan.ts'

const { tokens } = await import('../src/design/design.ts')
const { createHeadlessRoom } = await import('./HeadlessRoom.ts')
const { CARD } = await import('../src/world/objects/DeskCards.ts')
const { DESK, EDGE_MM, planDesk } = await import('../src/world/deskPlan.ts')
const { frameRoom } = await import('../src/world/framing.ts')
const { describeRooms } = await import('../src/world/figures/describeRooms.ts')
const { BASE, FIGURE_PLACE, FIGURES, figureStops, isSignAbove, placeOutside, SHORT_STRIP, SIGN, STRIP, thingsAtCard } = await import('../src/world/figures/figurePlan.ts')
const { VEIL_Z } = await import('../src/world/depths.ts')
const { shutterDepth } = await import('../src/world/figures/RoomShutter.ts')
const { BOOK_WHEEL, FILM_WHEEL, trayAt } = await import('../src/world/objects/wheelPlan.ts')
const { RoomsSide } = await import('../src/world/figures/RoomsSide.ts')

/** The page listens to nothing. */
const DEAF = { onHere: () => undefined, onAsk: () => undefined, onLeft: () => undefined, onOrder: () => undefined }

const room = await createHeadlessRoom(40)
const { engine } = room
const { desk } = engine.objects
const windowOf = (width: number, height: number) => ({ width, plan: planDesk(frameRoom(width, height, engine.room, tokens), tokens) })
/** Half of the width that the window shows at a depth of the desk. */
const halfAt = ({ width, plan }: ReturnType<typeof windowOf>, z: number) => ((width / 2 / plan.unit) * (plan.distance - z)) / plan.distance

void test('a wide window shows all figures at one stop, and a phone shows one large figure at a time with the edge of the next one', () => {
  for (const [width, height] of [[1000, 600], [1150, 650], [1920, 1080], [5120, 1440]] as const) assert.deepEqual(figureStops(windowOf(width, height), 2), [FIGURE_PLACE.x], `${String(width)}x${String(height)}`)
  const phone = windowOf(390, 844)
  const stops = figureStops(phone, 2)
  assert.deepEqual(stops, [680, 840])
  const half = halfAt(phone, FIGURE_PLACE.z + BASE.front)
  assert.ok(half > BASE.width / 2, 'The figure is wider than the window.')
  assert.ok(half > FIGURE_PLACE.pitch - BASE.width / 2, 'Nothing of the next figure is in the view.')
})

void test('the whole sign is in the view of the reader at the card, in each window', () => {
  for (const [width, height] of [[390, 844], [834, 1112], [1150, 650], [3440, 1440]] as const) {
    const window = windowOf(width, height)
    const { x } = isSignAbove(window) ? SIGN.above : SIGN.beside
    assert.ok(x + SIGN.width / 2 + SIGN.rim < halfAt(window, SIGN.z), `${String(width)}x${String(height)}`)
  }
})

void test('in the library view, the sign and the figures are below the window', () => {
  const lens = Math.tan((tokens['scene.lens'] * Math.PI) / 360)
  for (const [width, height] of [[390, 844], [1150, 650], [1920, 1080], [3440, 1440], [5120, 1440]] as const) {
    const window = windowOf(width, height)
    const { distance, above } = window.plan
    for (const thing of thingsAtCard(window)) {
      const y = height / 2 + ((above.library - thing.height) * (height / 2 / lens)) / (distance - thing.z)
      assert.ok(y > height, `${String(width)}x${String(height)}: a thing of ${String(thing.height)} mm is in the view.`)
    }
  }
})

void test('the figures come only while nobody sees the desk, the sign leads to them, and the other rooms open there', async () => {
  await room.run(1)
  engine.look('desk', false)
  await room.run(3)
  const side = new RoomsSide(engine)
  const remove = engine.addExtra('rooms', side)
  const leave = side.join(DEAF)
  const opened: readonly FigureName[] = ['films']
  const rooms = { order: ['films', 'books'] as const, opened, open: (name: FigureName) => { asked.push(name) }, reorder: () => undefined }
  const asked: string[] = []
  side.setStops([FIGURE_PLACE.x], false)
  side.update({ isFirst: false, isAtRooms: false, ...rooms })
  await room.run(0.5)
  assert.ok(!side.probe().isHere && !side.group.visible, 'The figures appear in front of the reader.')
  engine.look('library', false)
  await room.run(3)
  engine.look('desk', false)
  await room.run(3)
  assert.ok(side.probe().isHere && side.group.visible)
  // Something can stand in front of the foot of the sign, so only its plate takes a press.
  assert.ok(side.signSpot.box.min.y - desk.group.position.y > 60)
  // The order of the reader's rooms.
  assert.deepEqual(side.probe().order, rooms.order)

  let isAtRooms = false
  const itemsNow = () => describeRooms(side, { view: 'desk', isAtKeeper: false, isAtRooms, setAtRooms: (next) => { isAtRooms = next }, takeCard: () => { asked.push('leave') } }, rooms)
  const [sign, ...others] = itemsNow()
  assert.ok(sign?.role === 'button' && others.length === 0)
  sign.use()
  side.update({ isFirst: false, isAtRooms, ...rooms })
  await room.run(6)
  assert.equal(desk.walk.x, FIGURE_PLACE.x)
  const [group] = itemsNow()
  assert.ok(group?.role === 'group')
  assert.deepEqual(group.items.map(({ name }) => name), ['rooms-films', 'rooms-books', 'rooms-sign'])
  for (const item of group.items.slice(0, 2)) item.use()
  assert.deepEqual(asked, ['books'], 'Only the room that isn\'t open opens.')
  // The room that the reader has comes to the middle of the view, and the reader stays at the desk.
  group.items[0]?.use()
  await room.run(3)
  assert.equal(desk.walk.x, side.probe().places[0])
  assert.ok(isAtRooms)
  group.items.at(-1)?.use()
  side.update({ isFirst: false, isAtRooms, ...rooms })
  await room.run(6)
  assert.equal(desk.walk.x, 0)
  leave()
  remove()
})

void test('a reader who rings the bell while the desk still goes down finds the sign and the figures there', async () => {
  const isInView = () => desk.edge !== null
  engine.look('library', false)
  await room.run(3)
  engine.look('desk', false)
  await room.run(3)
  const side = new RoomsSide(engine)
  const remove = engine.addExtra('rooms', side)
  const leave = side.join(DEAF)
  side.setStops([FIGURE_PLACE.x], false)
  side.update({ isFirst: false, isAtRooms: false, order: FIGURES, opened: ['films'] })
  engine.look('library', false)
  await room.run(0.1)
  assert.ok(isInView() && !side.probe().isHere, 'The desk is out of the view already.')
  engine.look('desk', false)
  await room.run(3)
  assert.ok(side.probe().isHere && side.group.visible, 'The desk came up without the sign and the figures.')
  assert.ok(isInView())
  // Nothing waits any more, so the desk turns around at once.
  engine.look('library', false)
  await room.run(0.1)
  engine.look('desk', false)
  let wasGone = false
  for (let step = 0; step < 30; step++) {
    await room.run(0.05)
    wasGone ||= !isInView()
  }
  assert.ok(!wasGone && isInView())
  leave()
  remove()
  engine.look('library', false)
  await room.run(3)
})

void test('a reader who rings the bell and then goes back to the library before the desk went down stays in the library', async () => {
  engine.look('desk', false)
  await room.run(3)
  const side = new RoomsSide(engine)
  const remove = engine.addExtra('rooms', side)
  const leave = side.join(DEAF)
  side.update({ isFirst: false, isAtRooms: false, order: FIGURES, opened: ['films'] })
  engine.look('library', false)
  await room.run(0.1)
  engine.look('desk', false)
  await room.run(0.1)
  engine.look('library', false)
  await room.run(3)
  assert.equal(desk.edge, null)
  leave()
  remove()
})

void test('a slip that goes changes only its own points, so no motion sends all figures again', async () => {
  const side = new RoomsSide(engine)
  const { geometry } = side.figures.painted
  const points = geometry.getAttribute('position') as BufferAttribute
  const lowest = () => Math.min(...Array.from({ length: points.count }, (_, index) => points.getZ(index)).slice(-20))
  side.figures.setOpen((name) => name === 'books')
  const shown = lowest()
  points.clearUpdateRanges()
  side.figures.setOpen(() => true)
  assert.equal(side.figures.painted.geometry, geometry, 'The figures are a new mesh.')
  assert.ok(lowest() < 0 && shown > 0, 'The slip of an open room is still in front of its base.')
  const sent = points.updateRanges.reduce((sum, { count }) => sum + count, 0)
  assert.ok(sent > 0 && sent < points.count * 3 * 0.05, `${String(sent)} of ${String(points.count * 3)} numbers go to the graphics card.`)
  side.dispose()
  return Promise.resolve()
})

void test('the graphics card keeps no picture of the figures after the desk went down', async () => {
  engine.look('library', false)
  await room.run(3)
  const side = new RoomsSide(engine)
  const remove = engine.addExtra('rooms', side)
  const leave = side.join(DEAF)
  side.setStops([FIGURE_PLACE.x], false)
  side.update({ isFirst: false, isAtRooms: false, order: FIGURES, opened: FIGURES })
  side.print(4)
  const released: string[] = []
  side.figures.paint.map?.addEventListener('dispose', () => released.push('paint'))
  engine.look('desk', false)
  await room.run(3)
  assert.ok(side.group.visible)
  assert.deepEqual(released, [], 'The figures lose their paint in the view of the reader.')
  engine.look('library', false)
  await room.run(3)
  assert.ok(!side.group.visible)
  assert.deepEqual(released, ['paint'])
  leave()
  remove()
})

void test('a reader who is not at the desk gets the figures at once, and the page knows it', async () => {
  engine.look('library', false)
  await room.run(3)
  const side = new RoomsSide(engine)
  const remove = engine.addExtra('rooms', side)
  let calls = 0
  const leave = side.join({ ...DEAF, onHere: () => { calls++ } })
  assert.ok(side.probe().isHere)
  assert.equal(calls, 1, 'The page has no button for a sign that the reader sees.')
  await room.run(1)
  assert.equal(calls, 1)
  leave()
  remove()
})

void test('a room that opens at the desk: the shutter comes down, the wall changes behind it, and the way sign comes only when it is up again', async () => {
  engine.look('desk', false)
  const side = new RoomsSide(engine)
  const remove = engine.addExtra('rooms', side)
  const leave = side.join(DEAF)
  side.setStops([FIGURE_PLACE.x], false)
  side.update({ isFirst: false, isAtRooms: true, order: FIGURES, opened: ['books'] })
  await room.run(6)
  const { waySign } = engine.objects
  const wall = engine.room.ends.right
  side.update({ isFirst: false, isAtRooms: true, order: FIGURES, opened: FIGURES })
  assert.ok(side.figures.isSlipFalling, 'The slip "Not open yet" disappears at once.')
  engine.setRow(FIGURES)
  assert.equal(engine.room.ends.right, wall, 'The wall changes in front of the reader.')
  let [hasChanged, wasShut, isUp, frames] = [false, false, false, 0]
  for (; frames < 600 && waySign.hotspotOf('right') === null; frames++) {
    const before = side.probe()
    await room.run(1 / 60)
    const isNew = engine.room.ends.right !== wall
    if (isNew && !hasChanged) assert.ok(before.isShutterDown, 'The reader sees how the wall changes.')
    hasChanged = isNew
    wasShut ||= side.probe().isShutterDown
    // The graphics card has nothing to do for a room that nobody sees. The view ends between the shutter and the wall, and only then.
    const { camera } = engine.rig
    const end = camera.position.z - camera.far
    assert.equal(end > 0 && end < shutterDepth(engine.room), side.probe().isShutterDown, `The view ends at ${String(end)} mm.`)
    isUp = wasShut && !side.probe().isShutterMoving
    assert.ok(isUp || waySign.hotspotOf('right') === null, 'The sign takes a press behind the shutter.')
    if (hasChanged && !isUp) assert.equal(waySign.liftOf('right'), 1, 'The sign comes down behind the shutter.')
    assert.equal(desk.walk.x, FIGURE_PLACE.x)
  }
  assert.ok(!side.figures.isSlipFalling)
  assert.ok(hasChanged && isUp && frames > 120 && frames < 360, `The sign is there after ${String(frames)} frames.`)
  engine.setRow(['books'])
  await room.run(6)
  assert.equal(engine.room.ends.right, wall)
  leave()
  remove()
})

for (const frame of [0.05, 0.1, 0.2]) {
  void test(`with frames of ${String(frame * 1000)} ms, a picture shows the closed shutter before a change that takes no time`, async () => {
    const side = new RoomsSide(engine)
    const remove = engine.addExtra('rooms', side)
    const leave = side.join(DEAF)
    let hasChanged = false
    side.shutter.cover('books', 0, () => { hasChanged = true }, () => undefined)
    side.update({ isFirst: false, isAtRooms: false, order: FIGURES, opened: ['books'] })
    const pictures: { isDown: boolean; hasChanged: boolean }[] = []
    do {
      await room.run(frame, frame)
      pictures.push({ isDown: side.probe().isShutterDown, hasChanged })
    } while (side.probe().isShutterMoving && pictures.length < 1000)
    const first = pictures.findIndex((picture) => picture.hasChanged)
    assert.ok(first > 0 && pictures[first - 1]?.isDown, 'The change comes before a picture of the closed shutter.')
    leave()
    remove()
  })
}

for (const frame of [1 / 60, 0.05, 0.1, 0.2]) {
  void test(`with frames of ${String(Math.round(frame * 1000))} ms, a picture shows the shutter down with the old wall, and it stays down until the new wall is complete`, async () => {
    engine.look('desk', false)
    const side = new RoomsSide(engine)
    const remove = engine.addExtra('rooms', side)
    const leave = side.join(DEAF)
    engine.setRow(['books'])
    await room.run(6)
    const wall = engine.room.ends.right
    engine.setRow(FIGURES)
    const pictures: { isDown: boolean; isNew: boolean }[] = []
    do {
      await room.run(frame, frame)
      pictures.push({ isDown: side.probe().isShutterDown, isNew: engine.room.ends.right !== wall })
    } while (side.probe().isShutterMoving && pictures.length < 1000)
    const first = pictures.findIndex(({ isNew }) => isNew)
    assert.ok(first > 0 && pictures.length < 1000)
    const down = pictures.findIndex(({ isDown }) => isDown)
    assert.ok(down >= 0 && down < first, 'No picture shows the closed shutter with the old wall.')
    assert.ok(pictures.slice(down, first + 1).every(({ isDown }) => isDown), 'The shutter goes up before the new wall is complete.')
    assert.ok(pictures.slice(0, first).every(({ isNew }) => !isNew))
    leave()
    remove()
  })
}

void test('the camera takes a new place at once behind the closed shutter, and goes there in the view of the reader', async () => {
  engine.look('desk', false)
  const side = new RoomsSide(engine)
  const remove = engine.addExtra('rooms', side)
  const leave = side.join(DEAF)
  await room.run(6)
  const { camera } = engine.rig
  const from = camera.position.x
  const framing = frameRoom(1150, 650, engine.room, tokens)
  const moved = { ...framing, stops: framing.stops.map((stop) => stop + 90) }
  engine.frame(moved)
  assert.ok(Math.abs(camera.position.x - from) < 5, 'The camera jumps in front of the reader.')
  await room.run(3)
  const there = camera.position.x
  assert.ok(Math.abs(there - from) > 50)
  side.shutter.cover('books', 0, () => { engine.frame(framing) }, () => undefined)
  side.update({ isFirst: false, isAtRooms: false, order: FIGURES, opened: FIGURES })
  for (let frames = 0; frames < 200 && !side.probe().isShutterDown; frames++) {
    assert.ok(Math.abs(camera.position.x - there) < 1)
    await room.run(1 / 60)
  }
  await room.run(2 / 60)
  assert.ok(side.probe().isShutterDown)
  assert.ok(Math.abs(camera.position.x - from) < 1, 'The camera still moves when the shutter goes up.')
  leave()
  remove()
  engine.look('library', false)
  await room.run(3)
})

void test('the shutter is in front of everything of the room and far behind the desk', () => {
  for (const wheel of [BOOK_WHEEL, FILM_WHEEL]) {
    const z = shutterDepth({ wheel, lift: engine.room.lift })
    const front = Math.max(...Array.from({ length: 300 }, (_, step) => trayAt(wheel, 0, step / 100).z))
    assert.ok(z > front + 20 && z > engine.room.lift.counter.front + 20, String(z))
    assert.ok(z > VEIL_Z + 20, 'The shade makes the shutter dark a second time.')
    for (const [width, height] of [[390, 844], [1150, 650], [5120, 1440]] as const) {
      const framing = frameRoom(width, height, engine.room, tokens)
      const { distance, back } = planDesk(framing, tokens)
      const camera = height / framing.scale / 2 / Math.tan((tokens['scene.lens'] * Math.PI) / 360)
      assert.ok(camera - distance - back + DESK.back > z + 200, `${String(width)}x${String(height)}`)
    }
  }
})

void test('the first choice: the figures come from outside of the view to the middle, ask, and go home behind the reader\'s back', async () => {
  engine.look('library', false)
  await room.run(3)
  engine.look('desk', false)
  await room.run(3)
  const side = new RoomsSide(engine)
  const remove = engine.addExtra('rooms', side)
  const heard: string[] = []
  const leave = side.join({ onHere: () => { heard.push('here') }, onAsk: () => { heard.push('ask') }, onLeft: () => { heard.push('left') }, onOrder: () => undefined })
  const window = windowOf(1150, 650)
  const outside = placeOutside(window, 2)
  assert.ok(outside - (FIGURE_PLACE.pitch + BASE.width) / 2 > halfAt(window, FIGURE_PLACE.z + BASE.back), 'A figure appears in the view.')
  side.setStops(figureStops(window, 2, 0), false, outside)
  // The card of the reader is in the slot, in front of the place of the figures.
  desk.setCards({ state: 'up', front: 'reader', hasOther: false, isTaken: false })
  await room.run(2)
  engine.setNoRoom(true)
  const state = { isAtRooms: false, order: FIGURES, opened: [] as FigureName[] }
  side.update({ ...state, isFirst: true })
  await room.run(2)
  assert.equal(side.probe().middle, outside, 'The figures go through the card.')
  desk.setCards({ state: 'gone', front: 'reader', hasOther: false, isTaken: false })
  let last = outside
  for (let frame = 0; frame < 400 && side.probe().first !== 'asks'; frame++) {
    await room.run(1 / 60)
    const { middle } = side.probe()
    assert.ok(side.group.visible, 'Nobody sees the figures come.')
    assert.ok(middle < last + 1e-6 && last - middle < 40, `The figures jump from ${String(last)} to ${String(middle)}.`)
    last = middle
  }
  assert.deepEqual(heard, ['ask'])
  assert.ok(last === 0 && side.figures.strip.visible && !side.sign.group.visible)
  assert.equal(engine.materials.veil.opacity, tokens['light.no-room'])

  // The room opens. The light of the room comes back only behind its shutter.
  side.update({ ...state, opened: ['films'], isFirst: true })
  assert.ok(!side.figures.isSlipFalling)
  const ends: string[] = []
  side.shutter.cover('films', 0, () => {
    engine.setNoRoom(false)
    assert.ok(side.probe().isShutterDown)
  }, () => { ends.push('up') })
  side.update({ ...state, opened: ['films'], isFirst: true })
  for (let frame = 0; frame < 300 && ends.length === 0; frame++) {
    await room.run(1 / 60)
    assert.equal(side.probe().middle, 0)
  }
  assert.equal(ends.length, 1)
  assert.equal(engine.materials.veil.opacity, tokens['light.desk-dim'])
  side.update({ ...state, opened: ['films'], isFirst: false })
  side.setStops(figureStops(window, 2), false, outside)
  await room.run(1)
  assert.equal(desk.walk.x, 0, 'The reader goes away with the figures.')
  assert.ok(side.probe().middle > 0 && side.probe().middle < FIGURE_PLACE.x)
  await room.run(3)
  assert.equal(side.probe().middle, FIGURE_PLACE.x)
  assert.deepEqual(heard, ['ask', 'left'])
  assert.deepEqual([side.figures.strip, side.sign.group].map(({ visible }) => visible), [false, false], 'The sign appears in front of the reader.')
  engine.look('library', false)
  await room.run(3)
  assert.deepEqual(heard, ['ask', 'left', 'here'])
  leave()
  remove()
})

void test('a shorter question is on the strip of each figure when the window shows one figure at a time', () => {
  const side = new RoomsSide(engine)
  side.print(1)
  side.setStops([-80, 80], true)
  side.figures.strip.geometry.computeBoundingBox()
  const box = side.figures.strip.geometry.boundingBox
  assert.ok(box && Math.abs(box.max.x - (FIGURE_PLACE.pitch + SHORT_STRIP.width) / 2) < 1)
  assert.ok(SHORT_STRIP.width / 2 < halfAt(windowOf(390, 844), FIGURE_PLACE.z + BASE.front), 'A part of the question is outside of the view.')
  side.dispose()
})

void test('in a narrow window, the arrow keys and a swipe go from figure to figure and stop at the last one', async () => {
  engine.look('desk', false)
  const side = new RoomsSide(engine)
  const remove = engine.addExtra('rooms', side)
  const leave = side.join(DEAF)
  const [first, second] = [680, 840]
  side.setStops([first, second], true)
  side.update({ isFirst: false, isAtRooms: true, order: FIGURES, opened: ['books'] })
  await room.run(6)
  assert.equal(desk.walk.x, first)
  assert.equal(side.goBy(-1), false)
  assert.equal(side.goBy(1), true)
  await room.run(4)
  assert.equal(desk.walk.x, second)
  assert.equal(side.goBy(1), false)
  // The hand pulls the desk to the right, so the first figure comes back.
  let presses = 0
  const grip = side.grab({ x: 0, y: 0 }, () => { presses++ })
  grip.move?.({ x: 60, y: 0 })
  assert.ok(desk.walk.x < second)
  grip.end({ x: 60, y: 0 }, false)
  await room.run(4)
  assert.equal(desk.walk.x, first)
  // A hand that doesn't move is a press, and it moves nothing.
  side.grab({ x: 0, y: 0 }, () => { presses++ }).end({ x: 1, y: 0 }, true)
  assert.equal(presses, 1)
  assert.equal(desk.walk.wanted, first)
  leave()
  remove()
  assert.equal(desk.walk.wanted, 0, 'The reader stays at figures that are gone.')
})

void test('during the question, only the edge of the card is up, and a reader who signs out sees the figures go away completely', async () => {
  for (const [width, height] of [[1150, 650], [390, 844], [5120, 1440]] as const) {
    engine.look('library', false)
    await room.run(3)
    engine.look('desk', false)
    await room.run(3)
    const side = new RoomsSide(engine)
    const remove = engine.addExtra('rooms', side)
    const leave = side.join(DEAF)
    const window = windowOf(width, height)
    const outside = placeOutside(window, 2)
    const stops = figureStops(window, 2, 0)
    side.setStops(stops, false, outside)
    const state = { isAtRooms: false, order: FIGURES, opened: [] as FigureName[] }
    const card = { front: 'reader', hasOther: false, isTaken: false } as const
    side.update({ ...state, isFirst: true })
    for (let frame = 0; frame < 400 && side.probe().first !== 'asks'; frame++) await room.run(1 / 60)
    const highest = () => desk.cards.groups.reader.position.y + CARD.height
    desk.setCards({ state: 'up', ...card })
    await room.run(2)
    assert.ok(desk.cards.isAllGone, 'A whole card comes up in front of the figures.')
    desk.setCards({ state: 'edge', ...card })
    await room.run(2)
    assert.ok(Math.abs(highest() - EDGE_MM) < 0.5, `The edge is ${String(highest())} mm high.`)
    assert.ok(highest() < STRIP.foot, 'The card hides words of the question.')
    if (stops.length > 1) {
      assert.ok(side.goBy(1))
      await room.run(2)
      assert.equal(desk.walk.x, stops[1], 'The edge of the card stops the walk.')
    }

    desk.setCards({ state: 'edge', ...card, isTaken: true })
    await room.run(0.5)
    const renewals: string[] = []
    desk.renewCard(() => { renewals.push('new words') })
    side.update({ ...state, isFirst: false })
    side.setStops(figureStops(window, 2), false, outside)
    desk.setCards({ state: 'up', ...card })
    let last = side.probe().middle
    for (let frame = 0; frame < 600 && side.probe().first !== null; frame++) {
      await room.run(1 / 60)
      const { middle } = side.probe()
      if (!side.figures.strip.visible) break
      assert.ok(side.group.visible && middle >= last - 1e-6 && middle - last < 80, 'The figures disappear or jump.')
      assert.ok(renewals.length === 0 || desk.cards.isAllGone, 'The next card comes up in front of the figures.')
      last = middle
    }
    assert.ok(last > outside - 5, 'The figures disappear in the view.')
    await room.run(3)
    assert.deepEqual([renewals.length, desk.walk.x, highest() > 100], [1, 0, true], 'The card for the next sign-in does not come.')
    desk.setCards({ state: 'gone', ...card })
    await room.run(2)
    leave()
    remove()
    side.dispose()
  }
})
