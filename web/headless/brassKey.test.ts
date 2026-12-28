import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Euler, Mesh, MeshStandardMaterial, Vector3, type BufferGeometry, type Object3D } from 'three'
import './fakeBrowser.ts'

const { BOARD, buildEyelet, buildFoot, buildFrame, buildShoe, buildString, buildTag, FOOT, HANG, HOOK, KEY_HANG, LEAN, SHOE, TAG, TAG_HANG } = await import('../src/world/keeper/boardForm.ts')
const { BrassKey } = await import('../src/world/keeper/BrassKey.ts')
const { KEY_PLACE, keyShare } = await import('../src/world/keeper/keeperPlan.ts')
const { KeyTagPaper } = await import('../src/world/keeper/KeyTagPaper.ts')
const { STAMP } = await import('../src/world/keeper/refusedStamp.ts')
const { buildKey, KEY } = await import('../src/world/keeper/keyForm.ts')
const { KeyBoard } = await import('../src/world/keeper/KeyBoard.ts')
const { DESK } = await import('../src/world/deskPlan.ts')
const { DeskWalk } = await import('../src/world/objects/DeskWalk.ts')
const { withoutBack } = await import('../src/world/objects/withoutBack.ts')
const { SOLID } = await import('../src/world/solidMarks.ts')
const { createHeadlessRoom } = await import('./HeadlessRoom.ts')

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
})

/** The boxes of the solid parts below an object. The parts of a merged geometry are separate. */
function solidsOf(root: Object3D, isIncluded: (mesh: Mesh) => boolean): Box3[] {
  root.updateMatrixWorld(true)
  const boxes: Box3[] = []
  root.traverse((object) => {
    if (!(object instanceof Mesh) || !isIncluded(object as Mesh)) return
    const { geometry, matrixWorld } = object as Mesh
    const corners = cornersOf(geometry).map((corner) => corner.applyMatrix4(matrixWorld))
    const parts = (geometry.userData['parts'] as { start: number; end: number; back?: number }[] | undefined) ?? [{ start: 0, end: corners.length }]
    for (const { start, end, back } of parts) {
      const box = new Box3().setFromPoints(corners.slice(start, end))
      // A molding is solid up to its back, as in `collisions.ts`.
      if (back !== undefined) box.min.z = Math.min(box.min.z, back + matrixWorld.elements[14])
      boxes.push(box)
    }
  })
  return boxes
}

void test('the shoe runs on the rail from stop to stop, and the board passes the pen, the bottle, the slot, and the card with space', async () => {
  const { engine, run } = await createHeadlessRoom(40)
  await run(1)
  const { desk } = engine.objects
  const { rail } = DESK
  const origin = desk.group.position.clone()
  // The desk top is at Y = 0, and the card slot at Z = 0. The things in the drawer are below the top.
  const things = solidsOf(desk.group, (mesh) => mesh.userData[SOLID] === true).map((box) => box.translate(origin.clone().negate())).filter(({ max }) => max.y > 0.01)
  // The pulley of the cord is behind the left stop, where the shoe never comes.
  const isOfRail = ({ min, max }: Box3) => min.z >= rail.z - 7 && max.z <= rail.z + 7 && (max.y < 5 || max.x < rail.left)
  // The plate of the catch is as high as the wood. The shoe goes over it.
  const isOfCatch = ({ min, max }: Box3) => min.x > rail.catch.from - 12 && max.x < rail.catch.to + 5 && max.y < 0.2
  const plate = things.filter(isOfCatch)
  assert.ok(plate.length > 0 && plate.every(({ max }) => max.y < SHOE.lip.bottom), 'The shoe rubs on the plate of the catch.')
  const [track, others] = [things.filter(isOfRail), things.filter((box) => !isOfRail(box) && !isOfCatch(box))]
  assert.ok(track.length > 10 && others.length > 5)
  // A card that is up leans back from the slot, and its front is the nearest thing to the board.
  others.push(...Object.values(desk.cards.groups).flatMap((card) => solidsOf(card, () => true)).map((box) => new Box3(new Vector3(box.min.x, 0, box.min.z), box.max)).map((box) => box.translate(origin.clone().negate())))
  const materials = new Proxy({}, { get: () => new MeshStandardMaterial() }) as ConstructorParameters<typeof KeyBoard>[0]
  const board = new KeyBoard(materials)
  board.group.position.z = KEY_PLACE.z
  const moving = solidsOf(board.group, (mesh) => mesh.userData[SOLID] === true)
  moving.push(...solidsOf(board.body, () => true).filter(({ min }) => min.y > SHOE.top))
  // The board goes along X only, so its place on X doesn't count: a thing is beside its complete way.
  const spaceTo = (own: Box3, other: Box3) => Math.max(own.min.z - other.max.z, other.min.z - own.max.z, own.min.y - other.max.y, other.min.y - own.max.y)
  const least = Math.min(...moving.flatMap((own) => others.map((other) => spaceTo(own, other))))
  assert.ok(least > 0.5, `The smallest space beside the way is ${least.toFixed(2)} mm.`)
  // The wood and the brass above the desk have at least 3 mm to all things that stand higher than the slot.
  const high = others.filter(({ max }) => max.y > 2)
  const nearest = Math.min(...moving.flatMap((own) => high.map((other) => spaceTo(own, other))))
  assert.ok(nearest > 3, `The nearest thing is ${nearest.toFixed(2)} mm away.`)
  // The bead is in the channel of the shoe, and nothing rubs.
  const shoe = solidsOf(board.group, (mesh) => mesh.userData[SOLID] === true).filter(({ max }) => max.y <= SHOE.top + 0.01)
  assert.equal(shoe.length, 4)
  const bead = track.filter(({ min, max }) => max.x - min.x > 1000)
  const rub = Math.min(...shoe.flatMap((own) => bead.map((other) => spaceTo(own, other))))
  assert.ok(rub > 0.1 && rub < 0.5, `The shoe is ${rub.toFixed(2)} mm from the rail.`)
  const inside = new Box3(new Vector3(-1, 0, rail.z - rail.bead), new Vector3(1, rail.height, rail.z + rail.bead))
  assert.ok(shoe.some(({ max }) => max.z < inside.min.z) && shoe.some(({ min }) => min.z > inside.max.z), 'The rail isn\'t between the two cheeks.')
  // At the keeper's side, the shoe stands at the stop, and it doesn't press on it.
  const gap = KEY_PLACE.atKeeper - KEY_PLACE.halfWidth - rail.left
  assert.ok(gap > 0 && gap <= 1, `The shoe is ${String(gap)} mm from the stop.`)
  assert.equal(SHOE.width, 2 * KEY_PLACE.halfWidth)
})

void test('each face of the shoe looks out of the brass', () => {
  const shoe = buildShoe()
  const [corners, normal, order] = [cornersOf(shoe), shoe.getAttribute('normal'), shoe.getIndex()]
  for (let index = 0; index < (order?.count ?? 0); index += 3) {
    const [a = 0, b = 0, c = 0] = [0, 1, 2].map((step) => order?.getX(index + step) ?? 0)
    const [one, two, three] = [corners[a], corners[b], corners[c]].map((corner) => corner ?? new Vector3()) as [Vector3, Vector3, Vector3]
    const out = two.clone().sub(one).cross(three.clone().sub(one))
    if (out.length() > 1e-4) assert.ok(out.dot(new Vector3().fromBufferAttribute(normal, a)) > 0, `A face looks into the shoe at ${one.toArray().join()}.`)
  }
})

void test('a thing without its back looks the same from each side where the camera can be', () => {
  for (const whole of [buildKey(), buildString()]) {
    const front = withoutBack(whole)
    const share = front.getAttribute('position').count / whole.getAttribute('position').count
    assert.ok(share < 0.95, `${String(share)} of the points stay.`)
    assert.equal((front.userData['parts'] as unknown[]).length, (whole.userData['parts'] as unknown[]).length)
    const [all, kept] = [whole, front].map((geometry) => {
      const [corners, order] = [cornersOf(geometry), geometry.getIndex()]
      return Array.from({ length: (order?.count ?? 0) / 3 }, (_, face) => [0, 1, 2].map((corner) => corners[order?.getX(face * 3 + corner) ?? 0] ?? new Vector3()))
    })
    const nameOf = (face: Vector3[]) => face.map((corner) => corner.toArray().join()).join(' ')
    const names = new Set((kept ?? []).map(nameOf))
    // The camera sees a triangle when it looks to the camera.
    for (const degrees of [-40, 0, 40]) {
      const angle = (degrees * Math.PI) / 180
      const eye = new Vector3(Math.sin(angle), 0, Math.cos(angle))
      for (const face of all ?? []) {
        const [a = eye, b = eye, c = eye] = face
        const out = b.clone().sub(a).cross(c.clone().sub(a))
        if (out.length() > 1e-6 && out.normalize().dot(eye) > 0.05) assert.ok(names.has(nameOf(face)), `A visible triangle is missing at ${String(degrees)} degrees.`)
      }
    }
  }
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
