import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Matrix4, MeshStandardMaterial, Vector3, type BufferGeometry } from 'three'
import './fakeBrowser.ts'

const { SHOE } = await import('../src/world/keeper/boardForm.ts')
const { KEY_PLACE, keyShare } = await import('../src/world/keeper/keeperPlan.ts')
const { DESK } = await import('../src/world/deskPlan.ts')
const { DeskWalk } = await import('../src/world/objects/DeskWalk.ts')
const { RailRun } = await import('../src/world/objects/RailRun.ts')
const { buildCord, buildHook, buildTooth, cordTo, PULLEY, TOOTH } = await import('../src/world/objects/railForm.ts')

const { rail } = DESK
const FRAME = 1 / 60
const materials = new Proxy({}, { get: () => new MeshStandardMaterial() }) as ConstructorParameters<typeof RailRun>[0]
const cornersOf = (geometry: BufferGeometry) => {
  const position = geometry.getAttribute('position')
  return Array.from({ length: position.count }, (_, index) => new Vector3().fromBufferAttribute(position, index))
}
const boardAt = (x: number) => ({ left: x - KEY_PLACE.halfWidth, right: x + KEY_PLACE.halfWidth })
const toothAt = (down: number) => {
  const turn = new Matrix4().makeTranslation(rail.catch.from, 0, 0).multiply(new Matrix4().makeRotationZ(-TOOTH.down * down))
  return cornersOf(buildTooth()).map((corner) => corner.applyMatrix4(turn))
}

/** Goes with the board from the card to the keeper's side, or back. Returns the place of the board and of the tooth in each frame. */
function walkTo(run: InstanceType<typeof RailRun>, walk: InstanceType<typeof DeskWalk>, x: number) {
  walk.goTo(x)
  const frames: { x: number; tooth: number; hook: number }[] = []
  const boardX = () => KEY_PLACE.atCard + (KEY_PLACE.atKeeper - KEY_PLACE.atCard) * keyShare([-900], walk.x)
  for (let frame = 0; frame < 600 && (walk.isMoving || run.isMoving); frame++) {
    const isLetGo = run.step(FRAME, walk.wanted !== 0)
    walk.step(FRAME, isLetGo || walk.x !== 0)
    run.carry(boardAt(boardX()))
    run.apply()
    frames.push({ x: boardX(), ...run.probe() })
  }
  assert.ok(!walk.isMoving && !run.isMoving, 'The board comes to rest.')
  return frames
}

void test('the catch lets the board go before it moves, and it holds the board again at its place beside the card', () => {
  const [run, walk] = [new RailRun(materials), new DeskWalk()]
  run.carry(boardAt(KEY_PLACE.atCard))
  const there = walkTo(run, walk, -900)
  const start = there.findIndex(({ x }) => x !== KEY_PLACE.atCard)
  assert.ok(start >= 3, `The tooth goes down in ${String(start)} frames before the board moves.`)
  assert.ok((there[start]?.tooth ?? 0) > 0.95)
  // The tooth doesn't come up again below the board.
  for (const { x, tooth } of there.slice(start)) if (x + KEY_PLACE.halfWidth > rail.catch.from) assert.ok(tooth > 0.95, `At ${x.toFixed(2)} mm, the tooth is at ${tooth.toFixed(2)}.`)
  assert.equal(there.at(-1)?.tooth, 0)
  assert.equal(there.at(-1)?.hook, rail.hook)
  const back = walkTo(run, walk, 0)
  // The tooth comes up only when the shoe is behind its face, and it needs more than one frame for it.
  const isOver = ({ x }: { x: number }) => x + KEY_PLACE.halfWidth > rail.catch.from && x - KEY_PLACE.halfWidth < rail.catch.to
  const end = back.findLastIndex(isOver) + 1
  for (const frame of back.slice(back.findIndex(isOver) + 1, end + 1)) assert.equal(frame.tooth, 1)
  assert.ok(KEY_PLACE.atCard - (back[end]?.x ?? 0) < 0.15)
  assert.ok(back.filter(({ tooth }, index) => index > end && tooth > 0).length >= 3)
  assert.equal(back.at(-1)?.tooth, 0)
})

void test('the weight makes the board a little faster up to the soft stop, and the reader pulls it back with an even speed', () => {
  const [run, walk] = [new RailRun(materials), new DeskWalk()]
  run.carry(boardAt(KEY_PLACE.atCard))
  const speedsOf = (frames: { x: number }[]) => frames.slice(1).map(({ x }, index) => Math.abs(x - (frames[index]?.x ?? x)) / FRAME)
  const middle = (speeds: number[], from: number, to: number) => speeds[Math.round(speeds.length * from + (speeds.length * (to - from)) / 2)] ?? 0
  const there = speedsOf(walkTo(run, walk, -900).filter(({ x }) => x < KEY_PLACE.atCard && x > KEY_PLACE.atKeeper))
  const fastest = there.indexOf(Math.max(...there))
  assert.ok(fastest > there.length * 0.45, `The board is fastest in frame ${String(fastest)} of ${String(there.length)}.`)
  assert.ok(middle(there, 0.5, 0.6) > middle(there, 0.2, 0.3) * 1.1)
  assert.ok((there.at(-1) ?? 100) < 25, 'The stop is soft.')
  const back = speedsOf(walkTo(run, walk, 0).filter(({ x }) => x < KEY_PLACE.atCard && x > KEY_PLACE.atKeeper))
  assert.ok(Math.abs(middle(back, 0.4, 0.5) / middle(back, 0.25, 0.35) - 1) < 0.03)
})

void test('the cord is always as long as the way from the wheel to the hook, and the hook holds the ring of the board', () => {
  const wire = new Box3().setFromPoints(cornersOf(buildHook()))
  for (const x of [KEY_PLACE.atKeeper, -200, KEY_PLACE.atCard, 900]) {
    const run = new RailRun(materials)
    run.carry(boardAt(x))
    run.apply()
    run.group.updateMatrixWorld(true)
    const hook = run.probe().hook
    const cord = new Box3().setFromPoints(cornersOf(buildCord().scale(cordTo(hook), 1, 1)))
    assert.ok(Math.abs(PULLEY.x + cord.max.x - (hook + wire.min.x)) < 1, 'The cord ends in the ball of the hook.')
    assert.ok(Math.abs(hook - (x - KEY_PLACE.halfWidth - rail.ring)) < 1e-9)
  }
  // The board at the stop and the empty hook are at the same place, so nothing jumps when the board leaves the hook or takes it.
  assert.ok(Math.abs(rail.hook - (KEY_PLACE.atKeeper - KEY_PLACE.halfWidth - rail.ring)) < 1e-9)
  assert.ok(cordTo(rail.hook) > 5, 'A short end of the cord is in front of the wheel.')
})

void test('the tooth holds the shoe, goes below it, and never goes through it on its way', () => {
  const left = KEY_PLACE.atCard - KEY_PLACE.halfWidth
  const up = toothAt(0)
  assert.ok(Math.max(...up.map(({ y }) => y)) > SHOE.top, 'The tooth is as high as the shoe.')
  const gap = left - Math.max(...up.filter(({ y }) => y > 0).map(({ x }) => x))
  assert.ok(gap > 0 && gap < 0.3, `The shoe is ${gap.toFixed(2)} mm from the tooth.`)
  for (let down = 0; down <= 1; down += 0.05) {
    for (const { x, y } of toothAt(down)) assert.ok(x < left || y < SHOE.lip.bottom, `The tooth is in the shoe at ${down.toFixed(2)}.`)
  }
  assert.ok(Math.max(...toothAt(1).map(({ y }) => y)) < SHOE.lip.bottom, 'The shoe has space above the tooth.')
})

void test('the empty hook goes to a new board and comes back to the wheel without it', () => {
  const run = new RailRun(materials)
  const go = (step: () => boolean) => {
    for (let frame = 0; frame < 600; frame++) if (step()) return
    assert.fail('The hook does not come to rest.')
  }
  go(() => { run.step(FRAME, false); return run.reach(700) })
  assert.equal(run.probe().hook, 700 - rail.ring)
  run.carry({ left: 700, right: 796 })
  run.release(true)
  assert.equal(run.probe().hook, 700 - rail.ring)
  go(() => { run.step(FRAME, false); return !run.isMoving })
  assert.equal(run.probe().hook, rail.hook)
  // Nobody sees the desk.
  run.carry({ left: 700, right: 796 })
  run.release(false)
  assert.equal(run.probe().hook, rail.hook)
  assert.equal(run.isMoving, false)
})
