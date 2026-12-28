import assert from 'node:assert/strict'
import { test } from 'node:test'
import './fakeBrowser.ts'

const { tokens } = await import('../src/design/design.ts')
const { createRoom } = await import('../src/world/room.ts')
const { layOutFilmRoom } = await import('../src/world/rooms/films/layout.ts')
const { BOOK_WHEEL } = await import('../src/world/objects/wheelPlan.ts')
const { Spring } = await import('../src/world/springs.ts')
const { farthestOverShelf, farthestWithRail, GROOVES_MIDDLE, handleLength, railBeside, reachOfRail, TAGS_OUT } = await import('../src/world/objects/dusterRail.ts')

const SHAPE = { bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }
const rooms = [['books', createRoom(SHAPE, tokens, BOOK_WHEEL)], ['films', layOutFilmRoom(SHAPE, tokens)]] as const
/** With the tag for the order by hand. */
const MOST_TAGS = 6
const FRAME = 1 / 60

for (const [name, room] of rooms) {
  void test(`the longest rail of the duster stays beside the wheel on its whole way home, ${name}`, () => {
    const farthest = farthestOverShelf(room, MOST_TAGS)
    assert.ok(farthest > (room.opening.left + room.opening.right) / 2, 'the rail can hang below the middle of the bookcase')
    for (let middle = room.opening.left; middle <= farthest; middle += 20) {
      const x = new Spring(middle + handleLength() * GROOVES_MIDDLE, 0.15, tokens['motion.travel'])
      const angle = new Spring(-Math.PI / 2, 0.002, tokens['motion.follow'])
      angle.aim(0)
      let seconds = 0
      for (let shown = 1; shown > 0; shown -= FRAME / TAGS_OUT.shut) {
        x.aim(Math.min(room.duster.x, farthestWithRail(room, MOST_TAGS, shown, angle.value)))
        x.step(FRAME)
        angle.step(FRAME)
        seconds += FRAME
        const free = room.cart.left - (x.value + railBeside(angle.value) + reachOfRail(MOST_TAGS, shown))
        assert.ok(free > 2, `from ${middle.toFixed(0)}, ${seconds.toFixed(2)} s: the rail ends ${free.toFixed(1)} mm beside the wheel`)
      }
      // The rail is in the handle, and the way goes on to the hook.
      x.aim(room.duster.x)
      for (; Math.abs(x.value - room.duster.x) > 1; seconds += FRAME) x.step(FRAME)
      assert.ok(seconds < 1.3, `from ${middle.toFixed(0)}: the duster is home after ${seconds.toFixed(2)} s`)
    }
  })
}
