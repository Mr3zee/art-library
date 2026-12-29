import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHeadlessRoom } from './HeadlessRoom.ts'

const { BoxGeometry, Mesh, MeshBasicMaterial } = await import('three')
const { SOLID } = await import('../src/world/solidMarks.ts')
const { crateFront } = await import('../src/world/objects/crateForm.ts')
const { frameRoom } = await import('../src/world/framing.ts')
const { tokens } = await import('../src/design/design.ts')
const { behindBooks, stripDepth, stripRect } = await import('../src/world/papers/stripRect.ts')

/** Runs a motion to its end. @returns the largest part of the way in one frame of 1/60 s, and the first one */
async function partsOf(run: (seconds: number) => Promise<void>, value: () => number, to: number) {
  const from = value()
  const parts: number[] = []
  for (let before = from; parts.length < 300; before = value()) {
    await run(1 / 60)
    parts.push(Math.abs((value() - before) / (to - from)))
  }
  return { most: Math.max(...parts), first: parts[0] ?? 0 }
}

// A reader can't follow a paper that has a half of its way in ten frames.
void test('a paper has an even pace, and one from behind other things goes more slowly', async () => {
  const room = await createHeadlessRoom(0, 4)
  const { engine } = room
  await room.rest()
  const rect = { left: 700, top: 300, width: 212, height: 140 }
  const homes = { usual: () => ({ x: 100, y: 100, scale: 0.5, angle: 0, z: 0 }), drawn: () => behindBooks(engine, null, rect, 1200, 400) }
  for (const [name, limit] of [['usual', 0.04], ['drawn', 0.025]] as const) {
    let way = 0
    const paper = engine.papers.add({ element: document.createElement('div'), rect, unit: 1, z: 1200, home: homes[name], parts: [], onWay: (value) => { way = value }, dispose: () => undefined })
    paper.open()
    const { most } = await partsOf(room.run, () => way, 1)
    assert.equal(way, 1)
    assert.ok(most < limit, `${name}: ${most.toFixed(3)} of the way in one frame`)
    engine.papers.remove(paper)
  }
  await room.close()
})

void test('the camera starts softly on its way to a near thing', async () => {
  const room = await createHeadlessRoom(0)
  const { rig } = room.engine
  await room.rest()
  const height = () => rig.camera.position.z
  const start = height()
  rig.goNear({ x: rig.view.x, y: rig.view.y, height: 400, rise: 0, shift: 0 })
  await room.rest()
  const near = height()
  rig.goNear(null)
  await room.rest()
  assert.ok(Math.abs(height() - start) < 1)
  rig.goNear({ x: rig.view.x, y: rig.view.y, height: 400, rise: 0, shift: 0 })
  const { most, first } = await partsOf(room.run, height, near)
  assert.ok(first < 0.001 && most < 0.035, `${first.toFixed(4)} of the way in the first frame, and at most ${most.toFixed(3)}`)
  await room.close()
})

void test('from an empty crate, the strip goes past the back board and below the lever, and it touches nothing', async () => {
  const room = await createHeadlessRoom(0)
  const { engine } = room
  await room.rest()
  const { box, z } = crateFront(engine.room)
  const [upper, lower] = [engine.project(box.left, box.top, z), engine.project(box.right, box.bottom, z)]
  const rect = stripRect(window.innerWidth, window.innerHeight, { left: upper.x, top: upper.y, width: lower.x - upper.x, height: lower.y - upper.y })
  // The reader has the strip nearer in a small window, so that it fits between the posts.
  const depth = stripDepth(frameRoom(window.innerWidth, window.innerHeight, engine.room, tokens))
  const element = document.createElement('div')
  element.className = 'crate-strip'
  const sheet = new Mesh(new BoxGeometry(rect.width, rect.height, 0.2), new MeshBasicMaterial())
  sheet.userData[SOLID] = true
  const strip = engine.papers.add({ element, rect, unit: 1, z: depth, home: () => behindBooks(engine, null, rect, depth, upper.y), parts: [sheet], dispose: () => undefined })
  const check = room.watch()
  strip.open()
  await room.rest()
  // The slip of an empty library lies in this room too, and the strip isn't about it.
  const things = check.stop().collisions.filter(({ first, second }) => ![first, second].includes('paper slip'))
  assert.deepEqual(things.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [])
  await room.close()
})
