import './fakeBrowser.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Group, MeshStandardMaterial, type BufferGeometry } from 'three'

const { SolidBuilder } = await import('../src/world/objects/SolidBuilder.ts')
const { BELL, buildBellFoot, buildButton, buildDome, SMALL_ROUND } = await import('../src/world/objects/bellForm.ts')
const { addDesk, addThroat, APRON, FRONT, SLOT, TOP } = await import('../src/world/objects/deskForm.ts')
const { BOTTLE, buildGlass, buildInk, CORK } = await import('../src/world/objects/inkBottle.ts')
const { tiltAfter } = await import('../src/world/objects/DeskBell.ts')
const { CARD, DeskCards } = await import('../src/world/objects/DeskCards.ts')
const { capPose, feltCap } = await import('../src/world/objects/feltCap.ts')
const { createHeadlessRoom } = await import('./HeadlessRoom.ts')
const { DESK } = await import('../src/world/deskPlan.ts')
const { Exchange } = await import('../src/world/objects/Exchange.ts')
const { buildTent, leanOf } = await import('../src/world/visit/tentForm.ts')

const pointsOf = (geometry: BufferGeometry) => {
  const position = geometry.getAttribute('position')
  return Array.from({ length: position.count }, (_, index) => [position.getX(index), position.getY(index), position.getZ(index)] as const)
}
const boxOf = (geometry: BufferGeometry) => new Box3().setFromPoints(pointsOf(geometry).map(([x, y, z]) => ({ x, y, z }) as never))

/** The largest distance between the round line and the straight parts of the outline, in millimeters. */
function cornerOf(geometry: BufferGeometry): number {
  const points = pointsOf(geometry)
  const radius = Math.max(...points.map(([x, , z]) => Math.hypot(x, z)))
  const angles = [...new Set(points.filter(([x, , z]) => Math.hypot(x, z) > radius - 0.01).map(([x, , z]) => Math.round(Math.atan2(z, x) * 1e4) / 1e4))].sort((a, b) => a - b)
  const gaps = angles.map((angle, index) => (angles[index + 1] ?? (angles[0] ?? 0) + Math.PI * 2) - angle)
  return radius * (1 - Math.cos(Math.max(...gaps) / 2))
}
/** At the near view of 12 pixels for a millimeter, a corner of this size has less than half of a pixel. */
const ROUND_MM = 0.04

void test('the bell has no corners', () => {
  for (const [name, geometry] of [['foot', buildBellFoot().build()], ['dome', buildDome().build()], ['button', buildButton().build()]] as const) {
    assert.ok(cornerOf(geometry) < ROUND_MM, `${name}: ${cornerOf(geometry).toFixed(3)} mm`)
  }
  for (const small of [buildBellFoot(SMALL_ROUND.foot), buildDome(SMALL_ROUND.dome), buildButton(SMALL_ROUND.button)]) assert.ok(cornerOf(small.build()) * 0.77 < ROUND_MM)
})

void test('a bell is one thing: the post goes through the dome, and the button stops on the nut', () => {
  const [foot, dome, button] = [buildBellFoot(), buildDome(), buildButton()].map((builder) => boxOf(builder.build()))
  assert.ok(foot && dome && button)
  assert.ok(Math.abs(foot.min.y) < 0.1)
  assert.ok(button.min.y < BELL.dome.top && button.max.y > BELL.dome.top, 'The post ends at the dome.')
  assert.ok(Math.abs(button.max.y - BELL.height) < 0.05)
  // The head of the button is 29.2 mm high. After its way it lies on the nut, and it isn't in it.
  assert.ok(Math.abs(29.2 - BELL.travel - dome.max.y) < 0.1, `${String(29.2 - BELL.travel)} and ${String(dome.max.y)}`)
})

void test('the bell never comes through the felt cap, and the cap on the bell has space in the closed drawer', () => {
  const size = 0.77
  const bell = [buildBellFoot(), buildDome(), buildButton()].flatMap((builder) => pointsOf(builder.build())).map(([x, y, z]) => [Math.hypot(x, z) * size, y * size] as const)
  // The widest part of the bell in each half of a millimeter.
  const wide = Array.from({ length: Math.ceil((BELL.height * size) / 0.5) }, (_, index) => {
    const [from, to] = [index * 0.5, (index + 1) * 0.5]
    return Math.max(...bell.filter(([, y]) => y >= from - 0.4 && y <= to + 0.4).map(([r]) => r))
  })
  const cap = pointsOf(feltCap())
  for (let cover = 0; cover <= 1.0001; cover += 0.02) {
    const pose = capPose(cover, size)
    const away = 52 * (1 - pose.way)
    for (const [x, y, z] of cap) {
      const [cos, sin] = [Math.cos(pose.turn), Math.sin(pose.turn)]
      const [px, py, pz] = [(x * cos + z * sin) * pose.wide + away, y * pose.high + pose.y, (z * cos - x * sin) * pose.wide]
      assert.ok(Math.hypot(px, pz) > (wide[Math.floor(py / 0.5)] ?? 0) || py > BELL.height * size, `At ${cover.toFixed(2)}, the bell is in the cap at the height ${py.toFixed(1)}.`)
    }
  }
  const pose = capPose(1, size)
  const top = Math.max(...cap.map(([, y]) => y)) * pose.high + pose.y
  assert.ok(top > BELL.height * size + 0.5 && top < 30, `The cap is ${top.toFixed(1)} mm high, and the drawer has 30 mm.`)
})

void test('the bottle of ink is square with a round neck, the ink is in the glass, and the cork is in the neck', () => {
  const glass = pointsOf(buildGlass())
  const reachAt = (from: number, to: number) => {
    const ways = glass.filter(([, y]) => y >= from && y <= to).map(([x, , z]) => Math.hypot(x, z))
    return Math.max(...ways) / Math.min(...ways)
  }
  assert.ok(reachAt(2, 21) > 1.2, 'The body is round, as a bell.')
  assert.ok(reachAt(31.3, 31.5) < 1.01, 'The neck is not round.')
  const ink = boxOf(buildInk())
  const wall = 18 - ink.max.x
  assert.ok(wall > 1 && ink.min.y > 3 && ink.max.y < 21, 'The ink comes out of the glass.')
  const [neck, lip] = [BOTTLE.at(-1), Math.max(...BOTTLE.map(([, y]) => y))]
  assert.ok(neck && Math.abs(neck[0] - CORK[0][0]) < 0.01 && CORK[0][1] < lip, 'A gap is around the cork.')
})

void test('a hit moves the dome at once in small swings, and it is quiet at the end', () => {
  const ways = Array.from({ length: 80 }, (_, frame) => tiltAfter(frame / 60))
  assert.equal(ways[0], 0)
  const peaks = [0, 12, 24, 36].map((from) => Math.max(...ways.slice(from, from + 12).map(Math.abs)))
  assert.ok((peaks[0] ?? 0) > 0.04, 'Nobody sees the swing.')
  peaks.slice(1).forEach((peak, index) => { assert.ok(peak < (peaks[index] ?? 0), 'The swing grows.') })
  assert.equal(ways.at(-1), 0)
  // The rim is on its lowest way 5.9 mm high, and the foot below it 3.4 mm.
  assert.ok(5.9 - Math.sin(Math.max(...ways)) * (BELL.dome.radius + 0.5) > 3.4, 'The dome hits its foot.')
})

void test('the top is thicker than a board, stands over the front, and has a real hole for the cards', () => {
  const wood = new SolidBuilder()
  addDesk(wood)
  const points = pointsOf(wood.build())
  const front = Math.max(...points.filter(([, y]) => y > -TOP + 1).map(([, , z]) => z))
  assert.ok(front - FRONT > 10, `The top is ${(front - FRONT).toFixed(1)} mm in front of the drawer.`)
  assert.ok(Math.min(...points.map(([, y]) => y)) < APRON.bottom, 'The desk has no foot.')
  const inSlot = points.filter(([x, y, z]) => Math.abs(x) < SLOT.width / 2 - 1 && Math.abs(z) < SLOT.depth - 0.05 && y > -TOP)
  assert.equal(inSlot.length, 0, 'Wood fills the slot.')
  const brass = new SolidBuilder()
  addThroat(brass)
  const lip = pointsOf(brass.build())
  assert.ok(lip.every(([x, , z]) => Math.abs(x) > CARD.width / 2 || Math.abs(z) > 2.3 + CARD.thickness / 2), 'The brass is in the way of a card.')
  assert.ok(Math.max(...lip.map(([, y]) => y)) <= SLOT.height + 1, 'The brass is too high.')
})

void test('the feet of the folded card stand on the bookcase', () => {
  const box = boxOf(buildTent(84, 25))
  assert.ok(Math.abs(box.min.y) < 0.1, String(box.min.y))
  assert.ok(box.max.y > 25 * Math.cos(leanOf(25)) - 0.1)
})

void test('two cards change their places in the slot, and they never go through each other or pop', () => {
  const material = new MeshStandardMaterial()
  const cards = new DeskCards({ deskCard: material, shade: material, footShade: material } as never)
  const show = (front: 'reader' | 'new') => cards.set({ state: 'up', front, hasOther: true, isTaken: false })
  const { reader, new: blank } = cards.groups
  const run = (check: (before: readonly number[]) => void, turnAt?: number) => {
    let hasTurned = false
    for (let frame = 0; frame < 600; frame++) {
      const before = [reader.position.y, blank.position.y]
      cards.step(1 / 60)
      cards.apply()
      check(before)
      if (turnAt !== undefined && !hasTurned && cards.turn > turnAt) {
        hasTurned = true
        show('reader')
      }
      if (!cards.isMoving) return
    }
    assert.fail('The cards never come to rest.')
  }
  show('reader')
  run(() => undefined)
  let isReaderAway = false
  const check = ([readerY = 0, blankY = 0]: readonly number[]) => {
    for (const [group, y] of [[reader, readerY], [blank, blankY]] as const) assert.ok(Math.abs(group.position.y - y) < 14, `A card jumps ${Math.abs(group.position.y - y).toFixed(1)} mm in one frame.`)
    const grooveOf = ({ position }: typeof reader) => position.z + position.y * Math.tan(DESK.lean)
    const isBeside = Math.abs(grooveOf(reader) - grooveOf(blank)) < CARD.thickness
    isReaderAway ||= reader.position.y < -CARD.height
    if (isBeside) assert.ok(reader.position.y + CARD.height * 0.99 < blank.position.y, 'The cards go through each other.')
  }
  show('new')
  run(check)
  assert.equal(cards.front, 'new')
  assert.ok(isReaderAway, 'The card of the reader never goes into the slot.')
  show('reader')
  run(check)
  assert.equal(cards.front, 'reader')
  for (const turnAt of [0.1, 0.45, 0.5, 0.8]) {
    show('new')
    run(check, turnAt)
    assert.equal(cards.front, 'reader')
  }
})

void test('an exchange has a soft start, goes on evenly, and turns back without a jump', () => {
  const exchange = new Exchange(1)
  exchange.aim(1)
  const values = [0]
  for (let frame = 0; frame < 200 && !exchange.isAtRest; frame++) {
    if (frame === 30) exchange.aim(0)
    exchange.step(1 / 60)
    values.push(exchange.value)
  }
  assert.equal(exchange.value, 0)
  const steps = values.slice(1).map((value, index) => value - (values[index] ?? 0))
  assert.ok((steps[0] ?? 1) < 0.005)
  assert.ok(steps.every((step) => Math.abs(step) < 0.018))
})

void test('the button of the bell goes down under a finger and with a press, and the dome swings and gets quiet', async () => {
  const { engine, run } = await createHeadlessRoom(40)
  await run(2)
  const { deskBell } = engine.objects as unknown as { deskBell: { hotspot: { onHover?: (isHovered: boolean) => void }; ring: () => void; button: Group; dome: Group } }
  const { button, dome } = deskBell
  deskBell.hotspot.onHover?.(true)
  await run(1)
  assert.ok(button.position.y < -0.5 && button.position.y > -BELL.travel / 2, String(button.position.y))
  deskBell.hotspot.onHover?.(false)
  await run(1)
  assert.equal(button.position.y, 0)
  deskBell.ring()
  let [lowest, turns, last] = [0, 0, 0]
  for (let frame = 0; frame < 60; frame++) {
    await run(1 / 60)
    lowest = Math.min(lowest, button.position.y)
    if (last * dome.rotation.z < 0) turns++
    last = dome.rotation.z || last
    // The rim is 2.5 mm above the foot.
    assert.ok(Math.abs(dome.rotation.z) * (BELL.dome.radius + 0.5) < 2)
  }
  assert.ok(lowest < -0.9 * BELL.travel, `The button goes only ${String(-lowest)} mm down.`)
  assert.ok(turns >= 4, `The dome turns back only ${String(turns)} times.`)
  await run(3)
  assert.equal(dome.rotation.z, 0)
  assert.equal(button.position.y, 0)
})

void test('a thing of the desk that nobody sees joins the room without a frame', async () => {
  const { engine, run } = await createHeadlessRoom(40)
  await run(2)
  const { desk, motor } = engine as unknown as { desk: { setGuest: (guest: unknown) => void; wakeGuest: () => void }; motor: { isMoving: boolean; redraw: () => void } }
  let redraws = 0
  const redraw = motor.redraw.bind(motor)
  motor.redraw = () => { redraws++; redraw() }
  const steps: string[] = []
  const group = new Group()
  group.visible = false
  engine.addExtra('guest', { group, kind: 'thing', dispose: () => undefined } as never)
  desk.setGuest({ needsSlot: false, isLifted: false, isMoving: false, step: () => steps.push('step'), show: () => steps.push('show') })
  desk.wakeGuest()
  assert.deepEqual(steps, ['step', 'show'])
  assert.equal(redraws, 0)
  assert.equal(motor.isMoving, false)
})

void test('a hidden thing of the desk gets a frame when it comes into the view', async () => {
  const { engine, run } = await createHeadlessRoom(40)
  await run(2)
  const { desk, motor } = engine as unknown as { desk: { edge: number | null; setGuest: (guest: unknown) => void }; motor: { redraw: () => void } }
  const group = new Group()
  group.visible = false
  engine.addExtra('guest', { group, kind: 'thing', place: () => { group.visible = desk.edge !== null }, dispose: () => undefined } as never)
  desk.setGuest({ needsSlot: false, isLifted: false, isMoving: false, step: () => undefined, show: () => undefined })
  let visibleFrames = 0
  const draw = motor.redraw.bind(motor)
  motor.redraw = () => { if (group.visible) visibleFrames++; draw() }
  await run(1)
  assert.equal(group.visible, false)
  engine.look('desk')
  await run(2)
  assert.equal(group.visible, true)
  assert.ok(visibleFrames > 0, 'The thing is in the view, and the room draws no frame.')
})
