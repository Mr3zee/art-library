import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Euler, MeshStandardMaterial, Vector3, type BufferGeometry, type Object3D } from 'three'
import './fakeBrowser.ts'

const { BOARD, buildEyelet, buildFoot, buildFrame, buildString, buildTag, FOOT, HANG, HOOK, KEY_HANG, LEAN, TAG, TAG_HANG } = await import('../src/world/keeper/boardForm.ts')
const { BrassKey } = await import('../src/world/keeper/BrassKey.ts')
const { KEY_PLACE, keyShare } = await import('../src/world/keeper/keeperPlan.ts')
const { KeyTagPaper } = await import('../src/world/keeper/KeyTagPaper.ts')
const { STAMP } = await import('../src/world/keeper/refusedStamp.ts')
const { buildKey, KEY } = await import('../src/world/keeper/keyForm.ts')
const { DeskWalk } = await import('../src/world/objects/DeskWalk.ts')

const cornersOf = (geometry: BufferGeometry) => {
  const position = geometry.getAttribute('position')
  return Array.from({ length: position.count }, (_, index) => new Vector3().fromBufferAttribute(position, index))
}
const key = cornersOf(buildKey())
const tag = [buildTag(), buildString(), buildEyelet()].flatMap(cornersOf)
const lowestZ = (corners: Vector3[]) => Math.min(...corners.map(({ z }) => z))

void test('the key is 60 mm long, and all its metal is in the given sizes', () => {
  const ends = key.map(({ y }) => y)
  assert.ok(Math.abs(Math.max(...ends) - Math.min(...ends) - KEY.length) < 0.1)
  assert.ok(Math.max(...key.map(({ x }) => Math.abs(x))) <= KEY.bowHalf)
  assert.ok(Math.max(...key.map(({ z }) => Math.abs(z))) <= KEY.thickHalf)
})

void test('the ring of the bow lies on the arm of the hook, so the hook carries the key', () => {
  const inner = HANG.y + KEY.ring.y + KEY.ring.hole
  assert.ok(Math.abs(inner - (HOOK.y + HOOK.arm)) < 0.01)
  // The tip of the hook is in front of the ring and higher than its wire, so the ring can't slide off.
  assert.ok(HOOK.tip.y + HOOK.tip.radius > HOOK.arm + 1)
})

void test('the key and the tag stay on their hooks and in the frame on the complete walk along the desk', () => {
  const [left, right, top] = [-BOARD.width / 2 + BOARD.rim, BOARD.width / 2 - BOARD.rim, BOARD.height - BOARD.rim]
  const materials = new Proxy({}, { get: () => new MeshStandardMaterial() }) as ConstructorParameters<typeof BrassKey>[0]
  const brass = new BrassKey(materials)
  brass.away = 600
  let largest = 0
  const look = (at: string) => {
    brass.group.updateMatrixWorld(true)
    const { metal, tag: paper, board } = brass
    const placed = (corners: readonly Vector3[], thing: Object3D) => corners.map((corner) => corner.clone().applyMatrix4(thing.matrix))
    const [ownKey, ownTag] = [placed(key, metal), placed(tag, paper.group)]
    assert.equal(metal.parent, board.body)
    assert.equal(paper.group.parent, board.body)
    for (const [name, corners] of [['key', ownKey], ['tag', ownTag]] as const) {
      assert.ok(lowestZ(corners) >= -0.01, `${at}, the ${name} is in the felt.`)
      assert.ok(corners.every(({ x, y }) => x > left && x < right && y > BOARD.rim && y < top), `${at}, the ${name} is in the frame.`)
    }
    assert.ok(Math.max(...ownKey.map(({ x }) => x)) < Math.min(...ownTag.map(({ x }) => x)), `${at}, the key is in the tag.`)
    // The point where a thing hangs never leaves the hook.
    for (const [thing, hang, x, y] of [[metal, KEY_HANG, HANG.x, HANG.y + KEY_HANG], [paper.group, TAG_HANG, TAG.x, TAG.top + TAG_HANG]] as const) {
      const point = new Vector3(0, hang, 0).applyMatrix4(thing.matrix)
      assert.ok(Math.hypot(point.x - x, point.y - y) < 0.001, `${at}, a thing leaves its hook.`)
      largest = Math.max(largest, Math.abs(thing.rotation.z))
    }
  }
  const walk = new DeskWalk()
  const stops = [-900]
  const go = (name: string, step: (seconds: number) => boolean) => {
    let was = brass.boardX
    for (let frame = 0; frame < 600; frame++) {
      const isMoving = step(1 / 60)
      brass.apply(keyShare(stops, walk.x))
      brass.swing(1 / 60, (brass.boardX - was) * 60)
      was = brass.boardX
      brass.apply(keyShare(stops, walk.x))
      if (frame % 3 === 0) look(`${name}, frame ${String(frame)}`)
      if (!isMoving && !brass.isSwinging) return
    }
    assert.fail(`${name}: the key doesn't come to rest.`)
  }
  brass.way.aim(1)
  go('The board comes', (seconds) => brass.way.step(seconds))
  assert.equal(brass.boardX, KEY_PLACE.atCard)
  for (const [x, place] of [[-900, KEY_PLACE.atKeeper], [0, KEY_PLACE.atCard]] as const) {
    walk.goTo(x)
    go(`The walk to ${String(x)}`, (seconds) => walk.step(seconds, true))
    assert.equal(brass.boardX, place)
  }
  assert.ok(largest > 0.02, 'What hangs on the board swings on the way.')
  brass.touch()
  go('The pointer', () => false)
  assert.deepEqual([brass.metal.rotation.z, brass.tag.group.rotation.z], [0, 0])
  brass.dispose()
})

void test('the foot carries the board: they touch, and none is in the other one', () => {
  const lean = (corners: Vector3[]) => corners.map((corner) => corner.applyEuler(new Euler(-LEAN, 0, 0)).add(new Vector3(0, FOOT.floor, 0)))
  const frame = lean(cornersOf(buildFrame()))
  const lowest = Math.min(...frame.map(({ y }) => y))
  assert.ok(lowest >= FOOT.slab && lowest < FOOT.slab + 0.3, `The board is ${(lowest - FOOT.slab).toFixed(2)} mm above the slab.`)
  const { lip, rail } = FOOT
  for (const { y, z } of frame) {
    assert.ok(y > lip.height || z < lip.from, 'The board is in the lip.')
    assert.ok(y > rail.height || z > rail.to, 'The board is in the rail.')
  }
  // The middle of its weight is above the slab, so it doesn't fall over.
  assert.ok(-Math.sin(LEAN) * (BOARD.height / 2) > FOOT.back + 8)
  const foot = cornersOf(buildFoot())
  assert.ok(Math.abs(Math.min(...foot.map(({ y }) => y))) < 0.01)
  // The pen lies behind the board. Its nearest end is at 90 mm.
  assert.ok(KEY_PLACE.z + Math.min(...foot.map(({ z }) => z)) > 92)
})

void test('only "Key refused" has a stamp on the tag, and the stamp is inside the red frame', () => {
  let stamps = 0
  const create = document.createElement.bind(document)
  Reflect.set(document, 'createElement', () => {
    const canvas = create('canvas')
    const context = canvas.getContext('2d')
    if (context) context.roundRect = () => { stamps++ }
    return canvas
  })
  const material = () => new MeshStandardMaterial()
  const paper = new KeyTagPaper({ deskCard: material(), keyTag: material(), deskBrass: material(), deskTwine: material() })
  paper.print(2)
  const stampsOf = (tag: Parameters<typeof paper.setTag>[0]) => {
    const before = stamps
    paper.setTag(tag)
    return stamps - before
  }
  assert.deepEqual((['NO_KEY_COPY', 'PROXY_PROBLEM', 'KEY_REFUSED', 'NOTHING'] as const).map(stampsOf), [0, 0, 1, 0])
  Reflect.set(document, 'createElement', create)
  const [half, tall] = [(STAMP.width / 2) * Math.cos(STAMP.turn), (STAMP.height / 2) * Math.cos(STAMP.turn) + (STAMP.width / 2) * Math.abs(Math.sin(STAMP.turn))]
  // The frame ends 2.3 mm from the edge.
  assert.ok(STAMP.x - half > 2.3 && STAMP.x + half < TAG.width - 2.3 && STAMP.y + tall < TAG.height - 2.3)
})
