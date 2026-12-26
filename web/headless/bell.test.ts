import './fakeBrowser.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const { ARM, LOOP } = await import('../src/world/objects/BellObject.ts')
const { RolledHood } = await import('../src/world/objects/rolledHood.ts')
const { Vector2 } = await import('three')

/** The largest angle between two neighbor parts of an outline that still looks round, in degrees. */
const ROUND = 24

void test('the loop of the bell lies on its arm', () => {
  const inside = LOOP.y + LOOP.radius - LOOP.wire
  assert.ok(Math.abs(inside - (ARM.y + ARM.radius)) < 0.1, String(inside))
})

void test('the hood has no corners, neither around the bell nor along its roll', () => {
  const hood = new RolledHood()
  const place = hood.geometry.getAttribute('position')
  const y = place.getY(0)
  const around = Array.from({ length: place.count }, (_, index) => index).filter((index) => index > 0 && Math.abs(place.getY(index) - y) < 1e-6).length
  assert.ok(360 / around < ROUND, `${String(around)} parts around`)
  for (const share of [0, 0.5, 1]) {
    hood.set(share)
    const outline = Array.from({ length: place.count / (around + 1) }, (_, row) => new Vector2(Math.hypot(place.getX(row * (around + 1)), place.getZ(row * (around + 1))), place.getY(row * (around + 1))))
    const ways = outline.slice(1).map((point, index) => point.clone().sub(outline[index] ?? point)).filter((way) => way.length() > 1e-3)
    // The first two parts are the edge at the neck, and the roll begins with a turn inside the felt.
    const roll = ways.slice(-18)
    const turns = roll.slice(1).map((way, index) => (Math.abs(way.angleTo(roll[index] ?? way)) * 180) / Math.PI)
    assert.ok(Math.max(...turns) < ROUND, `${String(share)}: ${String(Math.max(...turns))}`)
  }
})
