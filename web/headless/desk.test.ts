import './fakeBrowser.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, MeshStandardMaterial, type BufferGeometry } from 'three'

const { SolidBuilder } = await import('../src/world/objects/SolidBuilder.ts')
const { turned } = await import('../src/world/objects/turned.ts')
const { BELL, buildBellFoot, buildButton, buildDome } = await import('../src/world/objects/bellForm.ts')
const { addDesk, addThroat, APRON, FERRULE, FRONT, GLASS, INK, LID, SLOT, TOP } = await import('../src/world/objects/deskForm.ts')
const { CARD, DeskCards } = await import('../src/world/objects/DeskCards.ts')
const { DESK } = await import('../src/world/deskPlan.ts')
const { Exchange } = await import('../src/world/objects/Exchange.ts')
const { buildTent, leanOf } = await import('../src/world/visit/tentForm.ts')

type Profile = readonly (readonly [number, number])[]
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

void test('the bell, the inkwell, and the lid have no corners', () => {
  for (const [name, geometry] of [['foot', buildBellFoot().build()], ['dome', buildDome().build()], ['button', buildButton().build()], ['lid', turned(LID, 56)]] as const) {
    assert.ok(cornerOf(geometry) < ROUND_MM, `${name}: ${cornerOf(geometry).toFixed(3)} mm`)
  }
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

void test('the ink is in the glass, and the lid is on it', () => {
  const widthAt = (profile: Profile, y: number) => {
    const next = profile.findIndex(([, high], index) => index > 0 && high >= y)
    const [[r0, y0], [r1, y1]] = [profile[next - 1] ?? [0, 0], profile[next] ?? [0, 0]]
    return y1 === y0 ? r1 : r0 + ((r1 - r0) * (y - y0)) / (y1 - y0)
  }
  for (const [radius, y] of INK) assert.ok(radius < widthAt(GLASS, y), `At ${String(y)}, the ink is out of the glass.`)
  const neck = GLASS.at(-1)
  assert.ok(neck && LID[0][0] > neck[0] && LID[0][1] < neck[1], 'The lid is not around the neck.')
  assert.ok(FERRULE.length > 3)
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
