import assert from 'node:assert/strict'
import { test } from 'node:test'
import './fakeBrowser.ts'

const { tokens } = await import('../src/design/design.ts')
const { frameRoom, nearestStop } = await import('../src/world/framing.ts')
const { createRoom, LENS } = await import('../src/world/room.ts')
const { layOutFilmRoom } = await import('../src/world/rooms/films/layout.ts')
const { BOOK_WHEEL } = await import('../src/world/objects/wheelPlan.ts')
const { SLIP_Z } = await import('../src/world/papers/slipRect.ts')
const { CARD_Z, placeCard } = await import('../src/world/papers/catalogRect.ts')

const { STRIP, stripDepth } = await import('../src/world/papers/stripRect.ts')
const { CRATE } = await import('../src/world/objects/crateForm.ts')
const { planDesk, DESK } = await import('../src/world/deskPlan.ts')

const SHAPE = { bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }
const rooms = [['books', createRoom(SHAPE, tokens, BOOK_WHEEL)], ['films', layOutFilmRoom(SHAPE, tokens)]] as const
const WINDOWS = [[1150, 650], [1440, 900], [1920, 1080], [2560, 1100], [1000, 600], [820, 600], [600, 900], [390, 844]] as const

// The card stands at the depth of the doors, and the rims and the trays of the wheel go from the wall to far in front of it.
for (const [name, room] of rooms) {
  void test(`a card of the catalog stands beside the wheel and in the window, ${name}`, () => {
    for (const [width, height] of WINDOWS) {
      const framing = frameRoom(width, height, room, tokens)
      const distance = height / framing.scale / 2 / LENS
      for (const [drawer, { x, width: wide }] of room.drawers.entries()) {
        const stop = nearestStop(framing, x + wide / 2)
        for (const isList of [false, true]) for (const target of [null, 200, 700, 1300]) {
          const { rect, tilt } = placeCard(framing, room, drawer, isList, target)
          const right = rect.left + rect.width + (Math.abs(Math.sin(tilt)) * rect.height) / 2
          const end = stop + (((right - width / 2) / framing.scale) * (distance - CARD_Z)) / distance
          const place = `drawer ${String(drawer)}, ${String(width)}x${String(height)}, target ${String(target)}`
          assert.ok(end < room.cart.left - 2, `${place}: the card ends ${(end - room.cart.left).toFixed(1)} mm behind the left side of the wheel`)
          assert.ok(rect.left >= tokens['size.near-margin'] - 0.01, `${place}: the card is in the window`)
        }
      }
    }
  })
  void test(`the strip of the crate fits between its posts at the size that it has in front of the reader, ${name}`, () => {
    for (const [width, height] of WINDOWS) {
      const framing = frameRoom(width, height, room, tokens)
      const [distance, depth] = [height / framing.scale / 2 / LENS, stripDepth(framing)]
      const wide = ((STRIP.width / framing.scale) * (distance - depth)) / distance
      const place = `${String(width)}x${String(height)}`
      assert.ok(wide < tokens['size.crate-width'] - 2 * (CRATE.board + CRATE.post), `${place}: the strip is ${wide.toFixed(1)} mm wide`)
      // The desk comes up in front of the strip.
      const desk = distance - planDesk(framing, tokens).distance + DESK.back
      if (depth > SLIP_Z) assert.ok(depth < desk, `${place}: the strip is at ${depth.toFixed(0)}, and the desk at ${desk.toFixed(0)}`)
    }
  })
}
