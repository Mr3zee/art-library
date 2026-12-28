import assert from 'node:assert/strict'
import { test } from 'node:test'
import { IN_CASE } from '../../../friends/caseSpace.ts'
import { planLeaflet } from './leafletPlan.ts'

const inHand = (screen: { width: number; height: number }, width: number, height: number) => ({ left: (screen.width - width) / 2, top: (screen.height - height) / 2, width, height })

for (const [width, height, side, high] of [[1440, 900, 533, 430], [1024, 768, 533, 430], [844, 390, 420, 350], [390, 844, 362, 300], [320, 568, 296, 245]] as const) {
  void test(`the leaflet and its cartridge fit in a window of ${String(width)} x ${String(height)}`, () => {
    const screen = { width, height }
    const { leaflet, cartridge } = planLeaflet(screen, inHand(screen, side, high))
    assert.ok(leaflet.left >= 12 && leaflet.top >= 12, 'The leaflet starts in the window.')
    assert.ok(leaflet.left + leaflet.width <= width - 12 && leaflet.top + leaflet.height <= height - 12, 'The leaflet ends in the window.')
    assert.ok(cartridge.left >= 12 && cartridge.top + 76 <= height, 'The name of the cartridge is in the window.')
    const over = [Math.min(leaflet.left + leaflet.width, cartridge.left + cartridge.width) - Math.max(leaflet.left, cartridge.left), Math.min(leaflet.top + leaflet.height, cartridge.top + cartridge.height) - Math.max(leaflet.top, cartridge.top)]
    assert.equal(Math.round(Math.min(...over)), 8, 'Only the edge of the leaflet is in the cartridge.')
    assert.ok(leaflet.width <= cartridge.width * IN_CASE, 'The leaflet is narrower than the space in the cartridge.')
    const isBeside = leaflet.left > cartridge.left + cartridge.width / 2
    const middle = ({ left, top, width, height }: typeof leaflet) => (isBeside ? top + height / 2 : left + width / 2)
    assert.ok(Math.abs(middle(leaflet) - middle(cartridge)) < 1e-6, 'The leaflet comes straight out.')
    if (isBeside) assert.ok(leaflet.height <= cartridge.height * IN_CASE, 'The leaflet is lower than the space in the cartridge.')
  })
}

void test('a wide window leaves the cartridge at its place', () => {
  const screen = { width: 1440, height: 900 }
  const place = inHand(screen, 533, 430)
  assert.deepEqual(planLeaflet(screen, place).cartridge, place)
})
