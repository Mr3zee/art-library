import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, CatmullRomCurve3, DoubleSide, Matrix4, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { facingOut } from './facingOut.testing.ts'
import { CORD, cordAt, cordParts, CRADLE, liftOf, phoneCase, receiverBody, ROCK, rockAfter } from './phoneForm.ts'

/** The upper end of the case. */
const CASE_TOP = 76

const near = (actual: number, expected: number, message: string) => { assert.ok(Math.abs(actual - expected) < 0.01, `${message}: ${String(actual)} instead of ${String(expected)}`) }

void test('the receiver is one body from ear piece to ear piece, and both halves are equal', () => {
  const body = receiverBody()
  const { min, max } = new Box3().setFromBufferAttribute(body.getAttribute('position') as never)
  near(max.x, -min.x, 'half width')
  assert.ok(max.x > 58 && max.x < 63, String(max.x))
  assert.equal(facingOut(body), 1)
})

void test('the handle lies on the two buttons of the cradle', () => {
  const position = receiverBody().getAttribute('position')
  for (const side of [-1, 1]) {
    let low = Infinity
    for (let index = 0; index < position.count; index++) if (Math.abs(position.getX(index) - side * CRADLE.x) < 2.5) low = Math.min(low, position.getY(index))
    assert.ok(Math.abs(low - CRADLE.y) < 0.6, `${String(low)} instead of ${String(CRADLE.y)}`)
  }
})

void test('the receiver never touches the case, at rest, under the pointer, and while the phone rings, and the cord stays outside', () => {
  const caseMesh = new Mesh(phoneCase(), new MeshBasicMaterial({ side: DoubleSide }))
  const ray = new Raycaster()
  const isInside = (point: Vector3) => {
    ray.set(point, new Vector3(1, 0.013, 0.007).normalize())
    return ray.intersectObject(caseMesh).length % 2 === 1
  }
  const position = receiverBody().getAttribute('position')
  for (const angle of [0, 0.045, -0.045, ROCK.tilt, -ROCK.tilt]) {
    const turn = new Matrix4().makeTranslation(CRADLE.y * Math.sin(angle), liftOf(angle) + CRADLE.y * (1 - Math.cos(angle)), 0).multiply(new Matrix4().makeRotationZ(angle))
    for (let index = 0; index < position.count; index += 3) {
      const point = new Vector3().fromBufferAttribute(position, index).applyMatrix4(turn)
      assert.ok(point.y > CASE_TOP + 1 || !isInside(point), `${String(angle)}: ${point.toArray().map((each) => each.toFixed(1)).join(', ')}`)
    }
  }
  const line = new CatmullRomCurve3(CORD.map(([x, y, z]) => new Vector3(x, y, z)), false, 'centripetal')
  // The last part is the plug in the side of the case. A coil has a radius of 3.7 mm.
  for (let step = 0; step <= 85; step++) {
    const point = line.getPointAt(step / 100)
    assert.ok(point.y > 3.65, `The cord is in the top of the cabinet: ${String(point.y)}`)
    for (const [x, z] of [[3.7, 0], [0, 3.7], [0, -3.7]] as const) assert.ok(!isInside(point.clone().add(new Vector3(x, 0, z))), `The cord is in the case at ${String(step)} percent.`)
  }
})

void test('only the hanging part of the cord moves, and no part of it goes into the top of the cabinet', () => {
  const { hanging, lying, hinge } = cordParts()
  const pointsOf = (geometry: typeof hanging, matrix = new Matrix4()) => Array.from({ length: geometry.getAttribute('position').count }, (_, index) => new Vector3().fromBufferAttribute(geometry.getAttribute('position'), index).applyMatrix4(matrix))
  // One ring of the tube has 8 points.
  const middleOf = (points: readonly Vector3[]) => points.slice(0, 7).reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(7)
  for (const { y } of pointsOf(lying)) assert.ok(y > 0.2, `The loop is at ${String(y)}`)
  const [joint, plug] = [pointsOf(lying).slice(0, 8), CORD[0]]
  for (const angle of [0, 0.045, -0.045, ROCK.tilt / 2, -ROCK.tilt / 2, ROCK.tilt, -ROCK.tilt]) {
    const { stretch, lean } = cordAt(angle)
    const moved = pointsOf(hanging, new Matrix4().makeTranslation(hinge).multiply(new Matrix4().makeRotationZ(lean)).multiply(new Matrix4().makeScale(1, stretch, 1)))
    for (const { y } of moved) assert.ok(y > 8, `${String(angle)}: the cord goes down to ${String(y)}`)
    const receiver = new Matrix4().makeTranslation(CRADLE.y * Math.sin(angle), liftOf(angle) + CRADLE.y * (1 - Math.cos(angle)), 0).multiply(new Matrix4().makeRotationZ(angle))
    const gap = middleOf(moved).distanceTo(new Vector3(...plug).applyMatrix4(receiver))
    assert.ok(gap < 0.4, `${String(angle)}: the cord is ${String(gap)} beside its plug`)
    for (const [index, point] of moved.slice(-8).entries()) {
      const step = point.distanceTo(joint[index] ?? new Vector3())
      assert.ok(step < 0.6, `${String(angle)}: a step of ${String(step)} between the two parts`)
    }
  }
})

void test('the ring starts and ends at rest, and everyone sees it', () => {
  for (const seconds of [-1, 0, ROCK.seconds, ROCK.seconds + 1]) assert.equal(rockAfter(seconds), 0)
  const highest = Math.max(...Array.from({ length: 200 }, (_, step) => liftOf(rockAfter((step / 200) * ROCK.seconds)) * 2))
  assert.ok(highest > 2.5, `Nobody sees a move of ${String(highest)} mm.`)
})

void test('the receiver lies on a button of the cradle at each angle', () => {
  for (const angle of [-0.07, -0.02, 0, 0.03, 0.07]) near(Math.min(...[1, -1].map((side) => liftOf(angle) + Math.sin(angle) * CRADLE.x * side)), 0, 'the lower end')
})

void test('the ring begins and stops without a jump', () => {
  // The first frame of 50 ms, and the last one of the screen, at the end of the receiver.
  const start = Math.max(...Array.from({ length: 11 }, (_, step) => Math.abs(rockAfter(step * 0.005)))) * 60
  const largest = Math.max(...Array.from({ length: 200 }, (_, step) => Math.abs(rockAfter((step / 200) * ROCK.seconds)))) * 60
  assert.ok(start < largest * 0.25, `${String(start)} of ${String(largest)} mm`)
  assert.ok(Math.abs(rockAfter(ROCK.seconds - 1 / 60)) * 60 < 0.02)
})
