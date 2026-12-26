import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Euler, MeshStandardMaterial, Vector3, type BufferGeometry } from 'three'
import './fakeBrowser.ts'

const { BOARD, buildEyelet, buildFelt, buildFittings, buildFrame, buildString, buildTag, HANG, HOOK, KEY_HANG, TAG, TAG_HANG } = await import('../src/world/keeper/boardForm.ts')
const { holdKey, holdTag } = await import('../src/world/keeper/holdKey.ts')
const { KeyTagPaper } = await import('../src/world/keeper/KeyTagPaper.ts')
const { STAMP } = await import('../src/world/keeper/refusedStamp.ts')
const { buildKey, KEY } = await import('../src/world/keeper/keyForm.ts')

const cornersOf = (geometry: BufferGeometry) => {
  const position = geometry.getAttribute('position')
  return Array.from({ length: position.count }, (_, index) => new Vector3().fromBufferAttribute(position, index))
}
const key = cornersOf(buildKey())
const fittings = cornersOf(buildFittings())
const tag = [buildTag(), buildString(), buildEyelet()].flatMap(cornersOf)
type Hold = ReturnType<typeof holdKey>
/** The points of a thing in the frame of the board. It leans around the point where it hangs. */
const placed = (corners: Vector3[], { x, up, z, lean }: Hold, hang: number, height: number, swing = 0) =>
  corners.map((corner) => corner.clone().add(new Vector3(0, -hang, 0)).applyEuler(new Euler(0, 0, lean + swing)).add(new Vector3(x, height + hang + up, z)))
const keyAt = (lift: number, swing = 0) => placed(key, holdKey(lift), KEY_HANG, HANG.y, swing)
const tagAt = (lift: number, swing = 0) => placed(tag, holdTag(lift), TAG_HANG, TAG.top, swing)
const lowestZ = (corners: Vector3[]) => Math.min(...corners.map(({ z }) => z))
const highestZ = (corners: Vector3[]) => Math.max(...corners.map(({ z }) => z))
const TIP = HOOK.tip.z + HOOK.tip.radius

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

void test('the ring never goes through the hook, on each part of the way off', () => {
  const arm = fittings.filter(({ x, y, z }) => Math.abs(x - HOOK.x) < 1.2 && Math.abs(y - HOOK.y) < 3 && z > 1.2)
  assert.ok(arm.length > 100)
  for (let lift = 0; lift <= 1.0001; lift += 0.01) {
    const { x, up, z, lean } = holdKey(lift)
    // The distance of each point of the hook from the wire of the ring, in the frame of the key.
    const wire = KEY.length / 2 - KEY.ring.y - KEY.ring.hole
    for (const point of arm) {
      const own = point.clone().sub(new Vector3(x, HANG.y + KEY_HANG + up, z)).applyEuler(new Euler(0, 0, -lean)).add(new Vector3(0, KEY_HANG, 0))
      const fromWire = Math.hypot(Math.hypot(own.x, own.y - KEY.ring.y) - KEY.ring.hole - wire / 2, own.z)
      assert.ok(fromWire > wire / 2 - 0.12, `At ${lift.toFixed(2)}, the hook is ${(wire / 2 - fromWire).toFixed(2)} mm in the ring.`)
    }
  }
})

void test('the way starts exactly on the hook and on the pin', () => {
  for (const [{ x, up, z, lean }, place] of [[holdKey(0), HANG], [holdTag(0), TAG]] as const) assert.ok(x === place.x && z === place.z && up === 0 && Math.abs(lean) === 0)
})

void test('the key and the tag never go into the felt, the frame, the hook, or each other', () => {
  const [left, right, top] = [-BOARD.width / 2 + BOARD.rim, BOARD.width / 2 - BOARD.rim, BOARD.height - BOARD.rim]
  for (let lift = 0; lift <= 1.0001; lift += 0.02) {
    const at = `At ${lift.toFixed(2)},`
    const [metal, paper] = [keyAt(lift), tagAt(lift)]
    for (const [name, corners] of [['key', metal], ['tag', paper]] as const) {
      assert.ok(lowestZ(corners) >= -0.01, `${at} the ${name} is in the felt.`)
      const isInside = corners.every(({ x, y }) => x > left && x < right && y > BOARD.rim && y < top)
      assert.ok(isInside || lowestZ(corners) > BOARD.proud, `${at} the ${name} is in the frame.`)
    }
    const isBeside = Math.max(...metal.map(({ x }) => x)) < Math.min(...paper.map(({ x }) => x))
    assert.ok(isBeside || highestZ(paper) < lowestZ(metal), `${at} the key is in the tag.`)
    const isTagAtHook = paper.some(({ x, y }) => Math.abs(x - HOOK.x) < 3 && Math.abs(y - HOOK.y) < 5)
    assert.ok(!isTagAtHook || lowestZ(paper) > TIP, `${at} the tag is in the hook.`)
  }
})

void test('in the hand, the key shows its flat side, and the tag hangs behind it', () => {
  const [metal, paper] = [keyAt(1), tagAt(1)]
  const wide = Math.max(...metal.map(({ x }) => x)) - Math.min(...metal.map(({ x }) => x))
  assert.ok(wide > KEY.bowHalf * 1.8)
  // Also when both swing as far as they can on the walk.
  for (const swing of [-0.16, 0, 0.16]) assert.ok(highestZ(tagAt(1, swing)) < lowestZ(keyAt(1, -swing)))
  assert.ok(Math.max(...paper.map(({ x }) => x)) > Math.max(...metal.map(({ x }) => x)) + 5, 'The key hides the tag.')
})

void test('the flat board with the key goes through the card slot', () => {
  const parts = [...[buildFrame(), buildFelt()].flatMap(cornersOf), ...tagAt(0)]
  const front = Math.max(...[...parts, ...fittings, ...keyAt(0)].map(({ z }) => z))
  const depth = front + BOARD.back + BOARD.strut
  assert.ok(depth <= 9, `The board is ${depth.toFixed(2)} mm deep.`)
  assert.ok(Math.max(...parts.map(({ y }) => y)) <= BOARD.height + 0.01)
})

void test('only "Key refused" has a stamp on the tag, and the stamp is inside the red frame', () => {
  let stamps = 0
  const create = document.createElement.bind(document) as (name: string) => HTMLCanvasElement
  document.createElement = ((name: string) => {
    const canvas = create(name)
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
  document.createElement = create as never
  const [half, tall] = [(STAMP.width / 2) * Math.cos(STAMP.turn), (STAMP.height / 2) * Math.cos(STAMP.turn) + (STAMP.width / 2) * Math.abs(Math.sin(STAMP.turn))]
  // The frame ends 2.3 mm from the edge.
  assert.ok(STAMP.x - half > 2.3 && STAMP.x + half < TAG.width - 2.3 && STAMP.y + tall < TAG.height - 2.3)
})
