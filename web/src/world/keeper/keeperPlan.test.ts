import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseDesign } from '../../design/validate.ts'
import { DESK, planDesk } from '../deskPlan.ts'
import type { Framing } from '../framing.ts'
import { KEEPER_SIDE, keeperStops, keyAway, KEY_PLACE, keyShare, nearestStop } from './keeperPlan.ts'

const { tokens } = parseDesign(JSON.parse(readFileSync(new URL('../../design/warm-study.design.json', import.meta.url), 'utf8')))
const planOf = (width: number, height: number) => planDesk({ width, height } as Framing, tokens)
const stopsOf = (width: number, height: number) => keeperStops({ width, plan: planOf(width, height) })
/** The ends of the desk top, see `deskForm.ts`. */
const BOARD_LEFT = -1800
const BOARD_RIGHT = 1500

void test('a usual window has one stop, a narrow one two, and a very narrow one three', () => {
  assert.deepEqual(stopsOf(1150, 650), [KEEPER_SIDE.middle])
  assert.deepEqual(stopsOf(3440, 1440), [KEEPER_SIDE.middle])
  assert.equal(stopsOf(820, 600).length, 2)
  assert.equal(stopsOf(390, 844).length, 3)
})

void test('the stops go from the card to the far end, and together they show the complete keeper’s side', () => {
  for (const [width, height] of [[1150, 650], [1000, 600], [820, 600], [600, 600], [390, 844], [320, 568]] as const) {
    const plan = planOf(width, height)
    const stops = keeperStops({ width, plan })
    const half = width / 2 / plan.unit
    assert.deepEqual(stops, [...stops].sort((a, b) => b - a), `${String(width)} px`)
    assert.ok((stops.at(-1) ?? 0) - half <= KEEPER_SIDE.left + 0.01, `The left end is in the view at ${String(width)} px.`)
    stops.slice(1).forEach((stop, index) => {
      assert.ok((stops[index] ?? 0) - half <= stop + half, `Nothing is between two stops at ${String(width)} px.`)
    })
    // The key is nearer to the reader, so the window shows less there.
    const halfAtKey = (half * (plan.distance - KEY_PLACE.z)) / plan.distance
    const [first = 0] = stops
    assert.ok(KEY_PLACE.atKeeper + KEY_PLACE.halfWidth <= first + halfAtKey && KEY_PLACE.atKeeper - KEY_PLACE.halfWidth >= first - halfAtKey, `The key is in the view of the first stop at ${String(width)} px.`)
  }
})

void test('the board doesn’t end in the view, also in the widest window', () => {
  for (const [width, height] of [[3440, 1440], [2560, 1080], [5120, 1440], [820, 600]] as const) {
    const plan = planOf(width, height)
    const halfAtBack = ((width / 2 / plan.unit) * (plan.distance - DESK.back)) / plan.distance
    assert.ok((keeperStops({ width, plan }).at(-1) ?? 0) - halfAtBack > BOARD_LEFT, `${String(width)}x${String(height)}`)
  }
})

void test('the key goes with the walk, and it stays at its place from stop to stop', () => {
  const stops = [-800, -900, -1000]
  assert.equal(keyShare(stops, 0), 0)
  assert.equal(keyShare(stops, -400), 0.5)
  for (const stop of stops) assert.equal(keyShare(stops, stop), 1)
  assert.equal(nearestStop(stops, -870), -900)
  assert.equal(nearestStop(stops, 0), -800)
})

void test('the board is at its place before the walk ends, and it never jumps or goes back', () => {
  assert.ok((1 - keyShare([-900], -891)) * (KEY_PLACE.atCard - KEY_PLACE.atKeeper) < 1)
  for (let x = 0; x < 900; x++) {
    const step = keyShare([-900], -x - 1) - keyShare([-900], -x)
    assert.ok(step > 0 && step < 1.2 / 900, `At ${String(x)} mm, the board moves by ${String(step)}.`)
  }
})

void test('without the role, the board stands on the desk outside of the view, in each window', () => {
  for (const [width, height] of [[390, 844], [820, 600], [1150, 650], [3440, 1440], [5120, 1440]] as const) {
    const plan = planOf(width, height)
    const away = keyAway({ width, plan })
    const halfAtBoard = ((width / 2 / plan.unit) * (plan.distance - KEY_PLACE.z)) / plan.distance
    assert.ok(away - KEY_PLACE.halfWidth > halfAtBoard, `${String(width)}x${String(height)}: the board is in the view.`)
    assert.ok(away >= KEY_PLACE.atCard && away + KEY_PLACE.halfWidth < BOARD_RIGHT, `${String(width)}x${String(height)}: the desk ends before the board.`)
  }
})
