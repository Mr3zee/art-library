import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BOOK_WHEEL, FILM_WHEEL, FRONT_TRAYS, WheelWay, isWhole, loadedAt, nextTurn, reachOf, trayAt, type WheelSize } from './wheelPlan.ts'

const WHEELS: [name: string, size: WheelSize][] = [['books', BOOK_WHEEL], ['films', FILM_WHEEL]]
const STEPS = 3600
const AIR_MM = 5
/** The wall, and the rails that stand out from it by at most 17. */
const RAILS_Z = { books: -262 + 17, films: -262 + 12 } as Record<string, number>
const FLOOR_Y = 34
/** The rim of the lamp. The one of the book room hangs 34 higher with the wheel. */
const LAMP_Y = { books: 754, films: 720 } as Record<string, number>

function boxOf(size: WheelSize, tray: number, turn: number) {
  const { y, z } = trayAt(size, tray, turn)
  return { bottom: y - size.board.thickness, top: y + Math.max(size.load, size.back), back: z - size.board.depth, front: z }
}

for (const [name, size] of WHEELS) {
  void test(`the trays of the wheel stay apart in a full turn, and they touch nothing in the room: ${name}`, () => {
    const [rails, lamp] = [RAILS_Z[name] ?? 0, LAMP_Y[name] ?? 0]
    let [nearest, highest, furthest] = [Infinity, 0, 0]
    for (let step = 0; step < STEPS; step++) {
      const boxes = Array.from({ length: size.trays }, (_, tray) => boxOf(size, tray, (step / STEPS) * size.trays))
      for (const [index, box] of boxes.entries()) {
        assert.ok(box.back >= rails + 2, `tray ${String(index)} is ${String(box.back - rails)} in front of the rails`)
        assert.ok(box.bottom >= FLOOR_Y + AIR_MM, `tray ${String(index)} is ${String(box.bottom - FLOOR_Y)} over the floor`)
        highest = Math.max(highest, box.top)
        furthest = Math.max(furthest, box.front)
        for (const other of boxes.slice(index + 1)) {
          nearest = Math.min(nearest, Math.max(box.bottom - other.top, other.bottom - box.top, box.back - other.front, other.back - box.front))
        }
      }
    }
    assert.ok(nearest >= AIR_MM, `two trays come as near as ${nearest.toFixed(1)}`)
    assert.ok(highest <= lamp - 12, `a tray goes up to ${highest.toFixed(1)}, and the lamp hangs at ${String(lamp)}`)
    assert.ok(Math.abs(furthest - reachOf(size)) < 0.01)
  })

  void test(`at a whole turn, two trays stand one above the other in front: ${name}`, () => {
    for (const turn of [-7, 0, 1, 12]) {
      const [upper, lower] = [trayAt(size, turn, turn), trayAt(size, turn + 1, turn)]
      assert.ok(Math.abs(upper.z - lower.z) < 1e-6)
      assert.ok(upper.y - size.board.thickness > lower.y + size.load)
      for (let tray = turn + FRONT_TRAYS; tray < turn + size.trays; tray++) assert.ok(trayAt(size, tray, turn).z < upper.z - 100)
    }
  })

  void test(`the wheel shows the right boards of the pile in front: ${name}`, () => {
    for (const goals of [[0], [1], [1, 0], [2, 3, 2], [4, 0], [98, 0, 98], [50, 98, 49, 51, 0], [20, 21, 7, 6]]) {
      const way = new WheelWay(size)
      let turn = 0
      for (const goal of goals) {
        turn = run(size, way, turn, way.aim(goal, turn))
        assert.deepEqual([way.boardOn(turn), way.boardOn(turn + 1)], [goal, goal + 1], goals.join())
        assert.ok(Math.abs(way.positionAt(turn) - goal) < 1e-6)
        way.settle(turn)
        assert.deepEqual([way.boardOn(turn), way.boardOn(turn + 1), way.positionAt(turn)], [goal, goal + 1, goal])
      }
    }
  })

  void test(`a far jump has at most two full turns, and a step to the next board is one tray: ${name}`, () => {
    for (const direction of [1, -1]) {
      const way = new WheelWay(size)
      const start = way.aim(200, 0)
      way.settle(start)
      assert.equal(way.aim(200 + direction, start), start + direction)
      assert.equal(Math.abs(way.aim(200 + 150 * direction, start) - start), 2 * size.trays)
    }
  })

  void test(`the wheel turns back in the middle of a jump, and no load in the view changes: ${name}`, () => {
    for (const [far, back] of [[100, 0], [100, 40], [100, 101], [60, 3], [9, 2]] as const) {
      for (let cut = 0.05; cut < 2 * size.trays; cut += 0.35) {
        const way = new WheelWay(size)
        const goal = way.aim(far, 0)
        if (cut >= goal) continue
        const middle = run(size, way, 0, cut)
        const [first, last] = loadedAt(size, middle)
        const loads = () => Array.from({ length: last - first + 1 }, (_, index) => way.boardOn(first + index))
        const [before, place] = [loads(), way.positionAt(middle)]
        const turn = way.aim(back, middle)
        assert.deepEqual(loads(), before, `${String(far)}, ${String(back)}, ${String(cut)}`)
        assert.ok(Math.abs(way.positionAt(middle) - place) < 1e-6, `the pointer jumps from ${String(place)} to ${String(way.positionAt(middle))}`)
        run(size, way, middle, turn)
        assert.deepEqual([way.boardOn(turn), way.boardOn(turn + 1)], [back, back + 1], `${String(far)}, ${String(back)}, ${String(cut)}`)
      }
    }
  })
}

void test('a wheel stops at each whole tray on its way, for one picture', () => {
  assert.equal(nextTurn(0, 0.4), 0.4)
  assert.equal(nextTurn(0.4, 1.3), 1)
  assert.equal(nextTurn(1, 1.3), 1.3)
  assert.equal(nextTurn(1, 3.3), 2)
  assert.equal(nextTurn(0.2, -0.4), 0)
  assert.equal(nextTurn(0, -1.4), -1)
  assert.equal(nextTurn(-1, -1), -1)
})

/** Turns the wheel as the room does it, and checks each picture: no board is on two trays, and a load comes or goes only at a whole tray. */
function run(size: WheelSize, way: WheelWay, from: number, to: number): number {
  let turn = from
  let before = loadedAt(size, turn)
  while (Math.abs(to - turn) > 1e-9) {
    const wasWhole = isWhole(turn)
    turn = nextTurn(turn, turn + Math.max(-0.13, Math.min(0.13, to - turn)))
    const now = loadedAt(size, turn)
    if (!wasWhole && !isWhole(turn)) assert.deepEqual(now, before)
    const boards = Array.from({ length: now[1] - now[0] + 1 }, (_, index) => way.boardOn(now[0] + index)).filter((board) => board !== null)
    assert.equal(new Set(boards).size, boards.length, `one board is on two trays: ${boards.join()}`)
    before = now
  }
  return turn
}
