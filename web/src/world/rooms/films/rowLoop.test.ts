import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CARTRIDGE, LANE_Z, placeX, UNSEEN_PLACES } from './friendsSetPlan.ts'
import { RowLoop, type LoopBody } from './rowLoop.ts'

const FRAME = 1 / 60
const create = (count: number, start = 0) => {
  const loop = new RowLoop()
  loop.setCount(count, start)
  return loop
}
/** The friends in the row, from the left. */
const shown = (loop: RowLoop) => loop.bodies().filter(({ z, friend }) => z === LANE_Z.open && friend !== null).sort((a, b) => a.x - b.x).map(({ friend }) => friend)
const from = (first: number, count = 8) => Array.from({ length: count }, (_, at) => first + at)

/** Looks at each frame of a way. */
function watch(loop: RowLoop, each: (now: LoopBody[], before: LoopBody[]) => void, seconds = 30) {
  let before = loop.bodies()
  for (let time = 0; time < seconds && loop.move(FRAME); time += FRAME) {
    const now = loop.bodies()
    each(now, before)
    before = now
  }
  assert.equal(loop.isMoving, false)
}

void test('with eight friends or fewer, the row has all of them and stands still', () => {
  for (const count of [0, 3, 8]) {
    const loop = create(count)
    loop.goTo(5)
    assert.equal(loop.isMoving, false)
    assert.deepEqual(shown(loop), from(0, count))
  }
})

void test('each way ends with the friends of its place, also a far one', () => {
  for (const [count, start, to] of [[9, 0, 1], [40, 0, 1], [40, 1, 0], [40, 0, 32], [40, 32, 0], [40, 10, 14], [500, 0, 492], [500, 492, 3]] as const) {
    const loop = create(count, start)
    loop.goTo(to)
    watch(loop, () => undefined)
    assert.deepEqual(shown(loop), from(to), JSON.stringify([count, start, to]))
  }
})

void test('a shorter list keeps the row full', () => {
  const loop = create(40, 32)
  loop.setCount(12)
  assert.deepEqual([loop.start, shown(loop)], [4, from(4)])
  loop.setCount(3)
  assert.deepEqual([loop.start, shown(loop)], [0, from(0, 3)])
})

void test('ways in both directions, one after the other, keep the order', () => {
  const loop = create(40, 12)
  for (const to of [13, 12, 15, 14, 3, 30, 29]) {
    loop.goTo(to)
    watch(loop, () => undefined)
    assert.deepEqual(shown(loop), from(to))
  }
})

void test('a cartridge gets another name only where nobody sees it', () => {
  const unseen = [placeX(UNSEEN_PLACES[0]) - 0.01, placeX(UNSEEN_PLACES[1]) + 0.01] as const
  for (const [start, to] of [[0, 32], [32, 0], [5, 9], [9, 5]] as const) {
    const loop = create(40, start)
    loop.goTo(to)
    watch(loop, (now, before) => {
      for (const [at, { friend, x, z }] of now.entries()) if (friend !== before[at]?.friend) assert.ok(z === LANE_Z.closed && x >= unseen[0] && x <= unseen[1], JSON.stringify([start, to, x, z]))
    })
  }
})

void test('no cartridge jumps, and none touches another one', () => {
  const loop = create(40, 0)
  // One step after a step to the same side, and after a step to the other side.
  for (const to of [32, 31, 30, 31, 2]) {
    let before = loop.bodies()
    loop.goTo(to)
    for (let isMoving = true; isMoving;) {
      isMoving = loop.move(FRAME / 20)
      const now = loop.bodies()
      for (const [at, one] of now.entries()) {
        const last = before[at]
        assert.ok(Math.hypot(one.x - last.x, one.z - last.z) < 5, JSON.stringify([to, last, one]))
        for (const other of now.slice(at + 1)) assert.ok(Math.abs(one.x - other.x) >= CARTRIDGE.width - 1e-6 || Math.abs(one.z - other.z) >= CARTRIDGE.depth - 1e-6)
      }
      before = now
    }
  }
})

void test('another target on the way goes there without a jump', () => {
  for (let frames = 1; frames < 200; frames += 7) {
    for (const to of [2, 10, 20, 31]) {
      const loop = create(40, 0)
      loop.goTo(32)
      for (let frame = 0; frame < frames; frame++) loop.move(FRAME)
      loop.goTo(to)
      watch(loop, () => undefined)
      assert.deepEqual(shown(loop), from(to), JSON.stringify([frames, to]))
    }
  }
})

void test('the wheel goes with the row, and it never jumps', () => {
  const loop = create(40, 5)
  for (const [to, steps] of [[8, 3], [6, 1], [38, 17]] as const) {
    let before = loop.position
    loop.goTo(to)
    for (let isMoving = true; isMoving;) {
      isMoving = loop.move(FRAME / 10)
      assert.ok(Math.abs(loop.position - before) < 0.1, JSON.stringify([to, before, loop.position]))
      before = loop.position
    }
    assert.equal(loop.position, steps)
  }
})

void test('the same friend is never in the row twice', () => {
  const loop = create(12, 0)
  loop.goTo(4)
  watch(loop, (now) => {
    const row = now.filter(({ z, friend }) => z > LANE_Z.closed + CARTRIDGE.depth / 2 && friend !== null).map(({ friend }) => friend)
    assert.equal(new Set(row).size, row.length)
  })
})
