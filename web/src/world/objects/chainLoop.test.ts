import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildLink, countLinks, lengthOf, placeOnLoop } from './chainLoop.ts'

const LOOP = { radius: 6.9, high: 440 }

void test('the chain has no gap and no corner at the ends of its straight parts', () => {
  const all = lengthOf(LOOP)
  for (let distance = 0; distance < all; distance += 0.5) {
    const [one, two] = [placeOnLoop(LOOP, distance), placeOnLoop(LOOP, distance + 0.5)]
    assert.ok(Math.abs(Math.hypot(two.x - one.x, two.y - one.y) - 0.5) < 0.01, String(distance))
    const turn = Math.abs(Math.atan2(Math.sin(two.angle - one.angle), Math.cos(two.angle - one.angle)))
    assert.ok(turn < 0.08, String(distance))
    // The angle is the direction of the way.
    assert.ok(Math.abs(-Math.sin(one.angle) - (two.x - one.x) / 0.5) < 0.05 && Math.abs(Math.cos(one.angle) - (two.y - one.y) / 0.5) < 0.05, String(distance))
  }
})

void test('the number of the links is even, so two neighbors never lie in the same direction', () => {
  for (const high of [100, 233.3, 440, 612.7]) assert.equal(countLinks({ radius: 6.9, high }) % 2, 0)
})

void test('a link is closed and round: two neighbors of its outline turn by 30 degrees at most, and by 45 on the small lever', () => {
  for (const isSmall of [false, true]) {
    const geometry = buildLink(isSmall)
    const [place, normal] = [geometry.getAttribute('position'), geometry.getAttribute('normal')]
    const outer = Array.from({ length: place.count }, (_, index) => index).filter((index) => Math.hypot(normal.getX(index), normal.getY(index)) > 0.99 && normal.getX(index) * place.getX(index) + normal.getY(index) * place.getY(index) > 0)
      .map((index) => ({ x: place.getX(index), y: place.getY(index), angle: Math.atan2(normal.getY(index), normal.getX(index)) }))
      .sort((one, two) => one.angle - two.angle)
    assert.ok(outer.length > 10)
    assert.ok(Math.max(...outer.map(({ y }) => y)) > 3.8 && Math.max(...outer.map(({ x }) => x)) < 2.6)
    outer.forEach(({ angle }, index) => {
      const next = outer[(index + 1) % outer.length]?.angle ?? 0
      const turn = Math.abs(Math.atan2(Math.sin(next - angle), Math.cos(next - angle)))
      assert.ok(turn < Math.PI / (isSmall ? 4 : 6) + 0.001, `${String(isSmall)} ${String(angle)} ${String(turn)}`)
    })
  }
})
