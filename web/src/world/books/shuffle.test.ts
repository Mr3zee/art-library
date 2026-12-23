import assert from 'node:assert/strict'
import { test } from 'node:test'
import { box, depthBetween } from '../solids.ts'
import { createPose, writePose, type Pose } from './pose.ts'
import { moveRow, spaceBetween, stayers, type RowBook } from './rowSpace.ts'
import { IN_SECONDS, moveOnTrack, planShuffle, type Mover } from './shuffle.ts'

/** Numbers that look random and are the same in each run. */
function createRandom(seed: number) {
  let state = seed
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    return state / 2_147_483_648
  }
}

function solidOf(pose: Pose, { thickness, height, width }: Pick<Mover, 'thickness' | 'height' | 'width'>) {
  const matrix = new Float32Array(16)
  writePose(matrix, 0, pose, 1, 0, 0, 0)
  return box(matrix, [0, 0, -width], [thickness, height, 0])
}

/** Two boards with books in any order. */
function shuffled(seed: number, count: number): Mover[] {
  const random = createRandom(seed)
  const books = Array.from({ length: count }, () => ({ thickness: 10 + Math.floor(random() * 40), height: 150 + random() * 110, width: 90 + random() * 80 }))
  const layOut = (order: readonly number[]) => {
    const places: Pose[] = []
    let [x, board] = [0, 0]
    for (const index of order) {
      const thickness = books[index]?.thickness ?? 0
      if (x + thickness > 440) [x, board] = [0, board + 1]
      places[index] = { ...createPose(), x, y: -board * 289, z: -9 }
      x += thickness + 1
    }
    return places
  }
  const order = books.map((_, index) => index)
  const from = layOut(order)
  const to = layOut(order.map((index) => [random(), index] as const).sort((a, b) => a[0] - b[0]).map(([, index]) => index))
  return books.map((book, index) => ({ ...book, from: from[index] ?? createPose(), to: to[index] ?? createPose(), isOut: false }))
}

void test('books in any order change their places and never touch', () => {
  for (const [seed, count] of [[1, 6], [2, 14], [3, 30], [4, 30], [5, 44]] as const) {
    const movers = shuffled(seed, count)
    const plan = planShuffle(movers)
    const end = Math.max(...plan.tracks.map(({ inAt }) => inAt))
    assert.ok(end + IN_SECONDS < 3, `${String(count)} books take ${end.toFixed(2)} s`)
    for (let step = 0; step <= (end + IN_SECONDS) * 60; step++) {
      const time = step / 60
      const solids = movers.map((mover, index) => {
        const pose = createPose()
        const track = plan.tracks[index]
        if (moveOnTrack(pose, mover.from, mover.to, track, plan, time)) pose.z += (mover.to.z - pose.z) * Math.min(1, (time - track.inAt) / IN_SECONDS)
        return solidOf(pose, mover)
      })
      solids.forEach((first, index) => {
        for (const second of solids.slice(index + 1)) assert.ok(depthBetween(first, second) < 0.5, `seed ${String(seed)} at ${time.toFixed(2)} s`)
      })
    }
  }
})

void test('the space between two books fits their boxes', () => {
  const random = createRandom(7)
  for (let count = 0; count < 300; count++) {
    const book = () => ({ x: 0, lean: (random() - 0.5) * 0.36, thickness: 8 + random() * 50, height: 120 + random() * 140, width: 130 })
    const [left, right] = [book(), book()]
    const space = spaceBetween(left, right)
    // A book that leans to the right stands on its right corner.
    const stand = ({ x, lean, thickness }: typeof left): Pose => ({ ...createPose(), lean, x: lean < 0 ? x + thickness * (1 - Math.cos(lean)) : x, y: lean < 0 ? -thickness * Math.sin(lean) : 0 })
    assert.ok(depthBetween(solidOf(stand(left), left), solidOf(stand({ ...right, x: space }), right)) < 0.05)
    assert.ok(depthBetween(solidOf(stand(left), left), solidOf(stand({ ...right, x: space - 2 }), right)) > 0)
  }
})

void test('a fast book pushes nothing through the next one', () => {
  const book = (x: number, wantedX: number, isFixed = false): RowBook => ({ x, wantedX, lean: 0, wantedLean: 0.1, thickness: 20, height: 200, isFixed })
  const row = [book(0, 30), book(21, 24), book(60, 90, true)]
  moveRow(row, { left: 0, right: 440 })
  for (const [each, next] of [[row[0], row[1]], [row[1], row[2]]] as const) assert.ok(each.x + spaceBetween(each, next) <= next.x + 0.4)
  assert.equal(row[2]?.x, 60)
})

void test('the books of the longest run in the same order can slide', () => {
  assert.deepEqual([...stayers([10, 50, 20, 30, 5, 40])].sort((a, b) => a - b), [0, 2, 3, 5])
  assert.equal(stayers([]).size, 0)
})
