import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Rect } from '../papers/rect.ts'
import { CARD, leaderTurn, planCan, type CanPlan, type Disc } from './canPlan.ts'

const SIZES = [[1150, 650], [1280, 800], [1920, 1080], [2560, 1080], [1000, 1000], [800, 650], [1024, 500], [768, 1024], [390, 844], [360, 640], [844, 390]] as const

const boxOf = ({ x, y, radius }: Disc): Rect => ({ left: x - radius, top: y - radius, width: 2 * radius, height: 2 * radius })
const isHigh = ({ can, card }: CanPlan) => can.x > card.left
const isApart = (a: Rect, b: Rect) => a.left + a.width <= b.left || b.left + b.width <= a.left || a.top + a.height <= b.top || b.top + b.height <= a.top

void test('the lid, the can, the leader, and the card are in the window, and none is over another one', () => {
  for (const [width, height] of SIZES) {
    const plan = planCan(width, height)
    const { lid, can, leader, card } = plan
    assert.ok(leader.left + leader.width + leaderTurn(plan) + leader.height / 2 <= Math.min(width, isHigh(plan) ? width : card.left), `the curve of the leader at ${String(width)}x${String(height)}`)
    const all = Object.entries({ lid: boxOf(lid), can: boxOf(can), leader, card })
    for (const [name, { left, top, width: wide, height: high }] of all) {
      assert.ok(wide > 0 && high > 0 && left >= 0 && top >= 0 && left + wide <= width && top + high <= height, `${name} at ${String(width)}x${String(height)}`)
    }
    for (const [index, [name, box]] of all.entries()) {
      for (const [other, second] of all.slice(index + 1)) assert.ok(isApart(box, second), `${name} and ${other} at ${String(width)}x${String(height)}`)
    }
  }
})

void test('the card has the size of the pages of a book in the usual windows, and a finger can press the leader', () => {
  assert.ok(planCan(1150, 650).unit > 2.6)
  assert.ok(planCan(390, 844).unit > 2.6)
  for (const [width, height] of SIZES) {
    const { card, unit, leader } = planCan(width, height)
    assert.ok(Math.abs(card.width - CARD.width * unit) < 0.001)
    assert.ok(leader.height >= 34)
  }
})
