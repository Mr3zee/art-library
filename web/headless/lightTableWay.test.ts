import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFilmRoom } from './HeadlessRoom.ts'

const { frameRoom, nearestStop } = await import('../src/world/framing.ts')
const { tokens } = await import('../src/design/design.ts')
const { LENS } = await import('../src/world/CameraRig.ts')
const { READING_Z, TABLE_Z } = await import('../src/world/depths.ts')
const { planBeside, planSeriesBeside } = await import('../src/world/films/besidePlan.ts')
const { planCan } = await import('../src/world/films/canPlan.ts')
const { planSeries } = await import('../src/world/films/seriesPlan.ts')
const { HANDLE, onWay, TABLE } = await import('../src/world/rooms/films/table/tablePlan.ts')

const WINDOWS = [[1150, 650], [1280, 800], [1440, 900], [1920, 1080], [2560, 1080], [844, 390], [390, 844], [820, 1180]] as const
/** The width of a case in millimeters: of one season, of more seasons, and of a series that fills two cases. No case is a film in its can. */
const CASES = [null, 44, 109, 250, 400] as const
const CASE_HEIGHT = 200
/** The deepest and the nearest part of the table, in its millimeters. */
const [BACK, FRONT] = [-14, 46]

/** Points from one edge of the table to the other one, with both edges. */
const pointsOf = (from: number, to: number) => Array.from({ length: 27 }, (_, index) => from + ((to - from) * index) / 26)
const [ACROSS, UP] = [pointsOf(HANDLE.x - HANDLE.radius, TABLE.width / 2), pointsOf(-TABLE.height / 2, TABLE.height / 2)]

interface Thing {
  name: string
  back: number
  front: number
  /** How deep a point is in the outline of the thing. */
  depthOf: (x: number, y: number) => number
}

void test('the way of the light table goes through no lid, no case, and no wheel, in each window', async () => {
  const room = await createFilmRoom(0)
  await room.rest()
  const { engine } = room
  const { place: lift } = engine.objects.lift
  const { counter } = lift
  const { cart } = engine.room
  const deepest: string[] = []
  for (const [width, height] of WINDOWS) {
    const framing = frameRoom(width, height, engine.room, tokens)
    const middle = nearestStop(framing, (counter.left + counter.right) / 2)
    const distance = height / framing.scale / 2 / LENS
    const unit = (distance - READING_Z) / distance / framing.scale
    const toRoom = (left: number, top: number) => ({ x: middle + (left - width / 2) * unit, y: framing.y + (height / 2 - top) * unit })
    for (const caseWidth of CASES) {
      const { lid } = planCan(width, height)
      const film = planBeside(width, height, lid)
      const series = caseWidth === null ? null : planSeriesBeside(width, height, caseWidth, planSeries(width, height, { width: caseWidth, hasOther: caseWidth === 400 }, false).scale)
      const { table } = series ?? film
      const near = { ...toRoom(table.x, table.y), scale: table.unit * unit, edge: 0 }
      const disc = series ? series.can : { ...film.lid, radius: lid.radius }
      const center = toRoom(disc.x, disc.y)
      const things: Thing[] = [
        { name: 'disc', back: TABLE_Z, front: READING_Z, depthOf: (x, y) => disc.radius * unit - Math.hypot(x - center.x, y - center.y) },
        { name: 'wheel', back: 0, front: TABLE_Z - 11, depthOf: (x) => Math.min(x - cart.left, cart.right - x) },
      ]
      if (series && caseWidth !== null) {
        const { x: left, y: bottom } = toRoom(series.hinge.left, series.hinge.top)
        const [right, top] = [left + caseWidth * series.scale * unit, bottom + CASE_HEIGHT * series.scale * unit]
        things.push({ name: 'case', back: TABLE_Z, front: READING_Z, depthOf: (x, y) => Math.min(x - left, right - x, y - bottom, top - y) })
      }
      for (const { name, back, front, depthOf } of things) {
        let most = 0
        for (let share = 0; share <= 1; share += 0.004) {
          const { x, y, z, turn, scale } = onWay(share, lift, near, cart.left)
          if (z + FRONT * scale < back || z + BACK * scale > front) continue
          const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
          for (const across of ACROSS) {
            for (const up of UP) {
              if (across < -TABLE.width / 2 && Math.abs(up) > HANDLE.half) continue
              most = Math.max(most, depthOf(x + (across * cos - up * sin) * scale, y + (across * sin + up * cos) * scale))
            }
          }
        }
        if (most > 0) deepest.push(`${String(width)} x ${String(height)}, case ${String(caseWidth)}: ${name} ${most.toFixed(1)} mm`)
      }
    }
  }
  assert.deepEqual(deepest, [])
  await room.close()
})
