import './fakeBrowser.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FigureName } from '../src/world/figures/figurePlan.ts'
import type { RoomsState } from '../src/world/figures/RoomsSide.ts'

/** The device asks for less motion (P-311). */
const deaf = () => undefined
Object.assign(globalThis, { matchMedia: () => ({ matches: true, addEventListener: deaf, removeEventListener: deaf }) })

const { createHeadlessRoom } = await import('./HeadlessRoom.ts')
const { FIGURE_PLACE, FIGURES } = await import('../src/world/figures/figurePlan.ts')
const { FigureRow } = await import('../src/world/figures/FigureRow.ts')
const { RoomsSide } = await import('../src/world/figures/RoomsSide.ts')
const { ShutterRun } = await import('../src/world/figures/ShutterRun.ts')

const FRAME = 1 / 60
const SWAPPED = ['films', 'books'] as const

void test('with calm motion, a new order puts the figures at their places at once, and none comes to the front', () => {
  const row = new FigureRow()
  row.arrange(SWAPPED, 'films')
  row.step(FRAME, 2)
  assert.ok(!row.isMoving)
  assert.deepEqual(SWAPPED.map((name) => row.placeOf(name)), [{ x: -80, z: 0 }, { x: 80, z: 0 }])
})

void test('with calm motion, a figure in the hand is at the hand, and the other one makes way at once', () => {
  const row = new FigureRow()
  row.hold('films', -80)
  row.step(FRAME, 2)
  assert.equal(row.placeOf('films').x, -80)
  assert.deepEqual(row.placeOf('books'), { x: 80, z: 0 })
  row.release(2)
  row.step(FRAME, 2)
  assert.ok(!row.isMoving)
  assert.deepEqual(SWAPPED.map((name) => row.placeOf(name)), [{ x: -80, z: 0 }, { x: 80, z: 0 }])
})

void test('with calm motion, the figures of the first choice are never between two places, and a slip doesn\'t fall', async () => {
  const room = await createHeadlessRoom(40)
  const { engine } = room
  await room.run(1)
  const side = new RoomsSide(engine)
  engine.addExtra('rooms', side)
  let isAsked = false
  side.join({ onHere: deaf, onLeft: deaf, onOrder: deaf, onAsk: () => { isAsked = true } })
  const OUTSIDE = 1400
  side.setStops([FIGURE_PLACE.x], false, OUTSIDE)
  const middles = new Set<number>()
  const watch = async (seconds: number) => {
    for (let frame = 0; frame < seconds / FRAME; frame++) {
      await room.run(FRAME)
      middles.add(side.figures.group.position.x)
      assert.ok(!side.figures.isSlipFalling, 'A slip falls.')
    }
  }
  const state = (isFirst: boolean, opened: readonly FigureName[]): RoomsState => ({ isFirst, isAtRooms: false, order: FIGURES, opened })
  engine.look('desk', false)
  side.update(state(true, []))
  await watch(3)
  assert.ok(isAsked)
  assert.equal(side.figures.group.position.x, 0)
  side.update(state(false, ['books']))
  await watch(2)
  assert.equal(side.probe().first, null)
  side.update(state(false, FIGURES))
  await watch(1)
  assert.deepEqual([...middles].filter((x) => ![OUTSIDE, 0, FIGURE_PLACE.x].includes(x)), [])
  await room.close()
})

void test('with calm motion, the shutter fades for a short time, and the room changes only while it hides everything', () => {
  const run = new ShutterRun()
  const moments: number[] = [run.moment]
  let changes = 0
  run.start(() => {
    changes++
    assert.equal(moments.at(-1), 0, 'The reader sees how the wall changes.')
  }, deaf)
  assert.ok(run.isFading)
  for (let frame = 0; frame < 600 && run.isMoving; frame++) {
    run.step(FRAME)
    moments.push(run.moment)
  }
  assert.equal(changes, 1)
  assert.ok(moments.some((moment) => moment > 0 && moment < 1), 'The shutter comes without a fade.')
  assert.ok(moments.length * FRAME < 0.6, `It takes ${(moments.length * FRAME).toFixed(2)} s.`)
})
