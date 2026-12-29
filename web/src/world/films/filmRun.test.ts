import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { planCan } from './canPlan.ts'
import { FilmRun } from './filmRun.ts'
import { LeaderWay, reelTurn } from './leaderPath.ts'
import { LEADER_FROM } from './openCanPose.ts'
import { Spring } from '../springs.ts'
import design from '../../design/warm-study.design.json' with { type: 'json' }

Object.assign(globalThis, { window: { matchMedia: () => ({ matches: false, addEventListener: () => undefined }) } })

/** The reel looks the same after this turn. */
const SPOKES = 360 / 5
/** The catalog records a motion with this many pictures in a second. The room draws more, and the eye sees no fewer. */
const PICTURES = 15

void test('from one picture to the next, the reel turns less than half of the way to the next spoke, so it never looks as if it turned back', () => {
  for (const [width, height] of [[960, 540], [1150, 650], [1920, 1080], [800, 650], [390, 844], [844, 390]] as const) {
    const plan = planCan(width, height)
    const { can: { radius } } = plan
    const way = new LeaderWay(plan, -7.5, 92, -40).place(1, (x, y, depth, target: Vector3) => target.set(x, -y, (depth / 92) * radius))
    const film = new FilmRun()
    for (const target of [1, 0] as const) {
      film.aim(target)
      const turns = [film.share]
      while (!film.isAtRest) {
        film.step(1 / 60)
        turns.push(film.share)
      }
      const steps = turns.map((share, index) => Math.abs(share - (turns[Math.max(0, index - 60 / PICTURES)] ?? 0)) * way.length)
      const most = (reelTurn(Math.max(...steps), radius) * 180) / Math.PI
      assert.ok(most < SPOKES / 2, `${String(width)}x${String(height)}: ${most.toFixed(0)} degrees`)
    }
  }
})

void test('the lid and the card start on their way back before the film is home, and they reach its way only after that', () => {
  const film = new FilmRun()
  film.jump(1)
  film.aim(0)
  // As in `OpenCan`.
  const cover = new Spring(1, 0.0004, { duration: (design.tokens['motion.open'] / 1000) * 1.7, bounce: 0 })
  let isTogether = false
  while (!film.isHome) {
    if (film.isNearlyHome) cover.aim(0)
    cover.step(1 / 60)
    film.step(1 / 60)
    isTogether ||= !film.isHome && cover.value < 1
    if (!film.isHome) assert.ok(cover.value > LEADER_FROM, `The lid is at ${cover.value.toFixed(2)}.`)
  }
  assert.ok(isTogether, 'The lid waits for the film.')
})
