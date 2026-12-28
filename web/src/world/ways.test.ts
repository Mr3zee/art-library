import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseDesign } from '../design/validate.ts'
import { frameRoom } from './framing.ts'
import { createRoom, type Room } from './room.ts'
import { layOutFilmRoom } from './rooms/films/layout.ts'
import { stepTo, viewOnWay, waysOf, withWays, type Side, type View } from './ways.ts'
import { BOOK_WHEEL } from './objects/wheelPlan.ts'

const { tokens } = parseDesign(JSON.parse(readFileSync(new URL('../design/warm-study.design.json', import.meta.url), 'utf8')))
const LENS = Math.tan((tokens['scene.lens'] * Math.PI) / 360)
const SHAPE = { bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }
const rooms = {
  books: withWays(createRoom(SHAPE, tokens, BOOK_WHEEL), { left: null, right: 'films' }),
  films: withWays(layOutFilmRoom(SHAPE, tokens), { left: 'books', right: null }),
}
/** How far the back of a cabinet is behind its front. */
const DEPTH_MM = 262
const WINDOWS = [[1150, 650], [1440, 900], [1920, 1080], [390, 844], [834, 1112], [2560, 1100], [3440, 1440], [2600, 700]] as const

const viewOf = (room: Room, [width, height]: readonly [number, number], side: Side): View => {
  const { scale, stops, y } = frameRoom(width, height, room, tokens)
  return { x: stops.at(side === 'left' ? 0 : -1) ?? 0, y, height: height / scale }
}

/** Some part of a cabinet is in the view, also when it is only its side. */
function isInView({ bookcase }: Room, origin: number, { x, height }: View, aspect: number): boolean {
  const distance = height / 2 / LENS
  const edges = [0, DEPTH_MM].flatMap((depth) => [bookcase.left, bookcase.right].map((edge) => ((origin + edge - x) * distance) / (distance + depth)))
  const half = (height * aspect) / 2
  return Math.max(...edges) > -half && Math.min(...edges) < half
}

void test('the rooms of a row know their neighbors', () => {
  assert.deepEqual(waysOf(['books', 'films'], 'books'), { left: null, right: 'films' })
  assert.deepEqual(waysOf(['books', 'films'], 'films'), { left: 'books', right: null })
  assert.deepEqual(waysOf(['books'], 'books'), { left: null, right: null })
  assert.deepEqual(waysOf(['books'], 'films'), { left: null, right: null })
  assert.equal(stepTo(rooms.books, rooms.films, 'right'), -stepTo(rooms.films, rooms.books, 'left'))
})

void test('two cabinets are never in the view together, and the view never ends behind a column (P-139)', () => {
  for (const window of WINDOWS) {
    const aspect = window[0] / window[1]
    for (const [here, there, side] of [['books', 'films', 'right'], ['films', 'books', 'left']] as const) {
      const [old, next] = [rooms[here], rooms[there]]
      const step = stepTo(old, next, side)
      const start = viewOf(old, window, side)
      const from = { ...start, x: start.x - step }
      const to = viewOf(next, window, side === 'left' ? 'right' : 'left')
      let last = from
      for (let part = 0; part <= 400; part++) {
        const view = viewOnWay(part / 400, from, to, aspect, LENS)
        const name = `${window.join('x')}, ${here} to ${there}, ${String(part / 400)}`
        assert.ok(!(isInView(old, -step, view, aspect) && isInView(next, 0, view, aspect)), name)
        // The camera never jumps. The floor stays in the picture, and only an extremely wide window needs the height for the signs.
        assert.ok(Math.abs(view.x - last.x) < 24 && Math.abs(view.height - last.height) < 24 && Math.abs(view.y - last.y) < 24, name)
        assert.ok(aspect > 3 || view.y - view.height / 2 < old.floor + 60, name)
        last = view
      }
      assert.deepEqual(viewOnWay(0, from, to, aspect, LENS), from)
      assert.ok(Math.abs(last.x - to.x) + Math.abs(last.y - to.y) + Math.abs(last.height - to.height) < 0.001)
    }
  }
})

void test('a very wide window at rest stops at the middle of the column', () => {
  for (const [room, side] of [[rooms.books, 'right'], [rooms.films, 'left']] as const) {
    const [width, height] = [2600, 700]
    const { stops, scale } = frameRoom(width, height, room, tokens)
    const [x = 0] = stops
    const edge = side === 'right' ? x + width / scale / 2 : x - width / scale / 2
    assert.ok(Math.abs(edge - room.ends[side]) < 0.01)
  }
})
