import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, BoxGeometry, CylinderGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Vector3, type BufferAttribute, type BufferGeometry } from 'three'
import { buildDome } from './bellForm.ts'
import { receiverBody } from '../rooms/films/phoneForm.ts'
import { addKnob, at, knobShadow } from './parts.ts'
import { coarsenShadow, coarseTriangles, onePointEach, shadowBox, shareShadow, turnedShadow, withPlainShadow } from './plainShadow.ts'
import { SOLID } from '../solidMarks.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { turned } from './turned.ts'

void test('only the piece shows in the picture, and only its plain form throws the shadow', () => {
  const box = new Box3().setFromArray([-1, -1, -1, 1, 1, 1])
  const mesh = withPlainShadow(new BoxGeometry(4, 4, 4, 3, 3, 3), [shadowBox(box)], new MeshStandardMaterial())
  const hooks = mesh as unknown as { onBeforeShadow: () => void; onAfterShadow: () => void }
  const seen = { start: 0, count: 6 * 9 * 2 * 3 }
  assert.deepEqual(mesh.geometry.drawRange, seen)
  hooks.onBeforeShadow()
  assert.equal(mesh.geometry.drawRange.start, seen.count)
  hooks.onAfterShadow()
  assert.deepEqual(mesh.geometry.drawRange, seen)
})

void test('the shadow of the bell has the size of its dome and is inside of it', () => {
  const boxOf = (form: BufferGeometry) => new Box3().setFromBufferAttribute(form.getAttribute('position') as BufferAttribute)
  const dome = buildDome().build()
  const [whole, plain] = [boxOf(dome), boxOf(turnedShadow(dome))]
  assert.ok(whole.containsBox(plain))
  assert.ok(whole.max.x - plain.max.x < 1)
  assert.ok(whole.max.y - plain.max.y < 1.5)
})

void test('the shadow of a knob is inside the knob, and has less than a fifth of its triangles', () => {
  const brass = new SolidBuilder()
  addKnob(brass, 3, 4, 5, 3.6)
  const [knob, plain] = [brass.build(), knobShadow(3, 4, 5, 3.6)]
  const boxOf = (form: BufferGeometry) => new Box3().setFromBufferAttribute(form.getAttribute('position') as BufferAttribute)
  assert.ok(boxOf(knob).containsBox(boxOf(plain)))
  assert.ok((plain.index?.count ?? 0) * 5 < (knob.index?.count ?? 0))
})

void test('the shadow of the telephone receiver has less than a fifth of its triangles, and the collision check sees only the receiver', () => {
  const built = (form?: Parameters<typeof receiverBody>[0]) => {
    const builder = new SolidBuilder()
    builder.add(receiverBody(form), at(0, 0, 0))
    return builder.build()
  }
  const [fine, plain] = [built(), built({ steps: 10, around: 16 })]
  const [seen, dark] = [fine.index?.count ?? 0, plain.index?.count ?? 0]
  assert.ok(dark * 5 < seen, `${String(dark)} of ${String(seen)}`)
  const { geometry } = withPlainShadow(fine, [plain], new MeshStandardMaterial())
  assert.equal(geometry.index?.count, seen + dark)
  assert.equal(geometry.userData['parts'], fine.userData['parts'])
})

const CELL = 4
const call = (mesh: Mesh, name: 'onBeforeShadow' | 'onAfterShadow') => { (mesh[name] as () => void)() }
const pointsOf = (geometry: BufferGeometry, corners: readonly number[]) => corners.map((corner) => new Vector3().fromBufferAttribute(geometry.getAttribute('position'), corner))
const trianglesOf = ({ index }: BufferGeometry) => [...(index?.array ?? [])]
/** The largest and the smallest place of some points in a direction. */
const reachOf = (points: readonly Vector3[], direction: Vector3) => {
  const ways = points.map((point) => point.dot(direction))
  return [Math.min(...ways), Math.max(...ways)] as const
}

void test('the shadow of a turned leg has the outline of the leg with few triangles', () => {
  const leg = turned([[0, 0], [6, 0], [8, 4], [6.6, 7.4], [11, 15], [13, 23], [11, 32], [0, 32]])
  const coarse = coarseTriangles(leg, CELL)
  assert.ok(coarse.length < trianglesOf(leg).length / 2, `${String(coarse.length / 3)} of ${String(trianglesOf(leg).length / 3)}`)
  const [own, other] = [pointsOf(leg, trianglesOf(leg)), pointsOf(leg, coarse)]
  for (let step = 0; step < 24; step++) {
    const angle = (step / 24) * Math.PI * 2
    const direction = new Vector3(Math.cos(angle), 0.3, Math.sin(angle)).normalize()
    const [[low, high], [coarseLow, coarseHigh]] = [reachOf(own, direction), reachOf(other, direction)]
    // A form that only gets smaller lets no shadow fall on the leg itself.
    assert.ok(coarseLow >= low - 1e-6 && coarseHigh <= high + 1e-6)
    assert.ok(coarseLow - low < 1.2 && high - coarseHigh < 1.2, `${String(coarseLow - low)}, ${String(high - coarseHigh)}`)
  }
})

void test('the triangles of a shadow keep the direction of the real ones', () => {
  const board = new SolidBuilder().block({ x: 0, y: 0, z: 0, width: 92, height: 12, depth: 12, bevel: 1, grain: 'x', seed: 1 }).build()
  const corners = pointsOf(board, coarseTriangles(board, CELL))
  // The bevels go away, so the board is a plain box.
  assert.equal(corners.length / 3, 12)
  let volume = 0
  for (let at = 0; at < corners.length; at += 3) {
    const [a, b, c] = corners.slice(at, at + 3) as [Vector3, Vector3, Vector3]
    volume += a.dot(b.cross(c)) / 6
  }
  assert.ok(volume > 0.6 * 92 * 12 * 12 && volume <= 92 * 12 * 12, String(volume))
})

void test('only the picture of the shadow has the coarse form', () => {
  const builder = new SolidBuilder()
  builder.add(new CylinderGeometry(20, 20, 60, 48), new Matrix4())
  const geometry = builder.build()
  const own = trianglesOf(geometry)
  const mesh = new Mesh(geometry)
  coarsenShadow(mesh, CELL)
  const drawn = () => trianglesOf(geometry).slice(geometry.drawRange.start, geometry.drawRange.start + geometry.drawRange.count)
  assert.deepEqual(drawn(), own)
  call(mesh, 'onBeforeShadow')
  assert.deepEqual(drawn(), coarseTriangles(geometry.clone().setIndex(own), CELL))
  assert.ok(drawn().length < own.length)
  call(mesh, 'onAfterShadow')
  assert.deepEqual(drawn(), own)
})

void test('the parts of one thing throw one shadow, and each part keeps its own picture', () => {
  const parts = [0, 40].map((x) => new Mesh(new SolidBuilder().block({ x, y: 0, z: 0, width: 30, height: 12, depth: 12, bevel: 1, grain: 'x', seed: 1 }).build()))
  const [first, second] = parts
  const own = pointsOf(first.geometry, trianglesOf(first.geometry))
  shareShadow(parts, CELL)
  const drawn = () => {
    const { geometry } = first
    return pointsOf(geometry, trianglesOf(geometry).slice(geometry.drawRange.start, geometry.drawRange.start + geometry.drawRange.count))
  }
  const across = new Vector3(1, 0, 0)
  assert.deepEqual(reachOf(drawn(), across), reachOf(own, across))
  call(first, 'onBeforeShadow')
  const [low, high] = reachOf(drawn(), across)
  assert.ok(low >= 0 && low < 1.5 && high > 68.5 && high <= 70, `${String(low)}, ${String(high)}`)
  call(first, 'onAfterShadow')
  assert.equal(drawn().length, own.length)
  assert.deepEqual(parts.map(({ castShadow }) => castShadow), [true, false])
  assert.equal(second.userData[SOLID], true)
})

void test('a part in a group below the first one throws its shadow at its own place', () => {
  const block = () => new SolidBuilder().block({ x: 0, y: 0, z: 0, width: 30, height: 12, depth: 12, bevel: 1, grain: 'x', seed: 1 }).build()
  const [top, below] = [new Group(), new Group()]
  const [first, second] = [new Mesh(block()), new Mesh(block())]
  below.position.x = 100
  second.position.x = 20
  top.position.x = 1000
  top.add(first, below.add(second))
  shareShadow([first, second], CELL)
  call(first, 'onBeforeShadow')
  const { geometry } = first
  const [, high] = reachOf(pointsOf(geometry, trianglesOf(geometry).slice(geometry.drawRange.start, geometry.drawRange.start + geometry.drawRange.count)), new Vector3(1, 0, 0))
  assert.ok(high > 148.5 && high <= 150, String(high))
})

void test('a shadow with each point only once has the same triangles, in the same directions', () => {
  for (const form of [new BoxGeometry(10, 20, 30), new CylinderGeometry(5, 8, 20, 24).toNonIndexed()]) {
    const once = onePointEach(form)
    const cornersOf = (geometry: BufferGeometry) => pointsOf(geometry, geometry.index ? trianglesOf(geometry) : Array.from({ length: geometry.getAttribute('position').count }, (_, corner) => corner)).map((point) => point.toArray())
    assert.deepEqual(cornersOf(once), cornersOf(form))
    assert.ok(once.getAttribute('position').count * 2 < form.getAttribute('position').count)
  }
})

void test('a thin part keeps its form in the shared shadow, and a part with a plain shadow of its own is refused', () => {
  const twine = () => {
    const builder = new SolidBuilder()
    builder.add(new CylinderGeometry(0.6, 0.6, 40, 8), new Matrix4())
    return new Mesh(builder.build())
  }
  const block = () => new Mesh(new SolidBuilder().block({ x: 0, y: 0, z: 0, width: 30, height: 12, depth: 12, bevel: 1, grain: 'x', seed: 1 }).build())
  const shadowOf = (cells: number | readonly number[]) => {
    const parts = [block(), twine()] as const
    shareShadow(parts, cells)
    call(parts[0], 'onBeforeShadow')
    const { geometry } = parts[0]
    return pointsOf(geometry, trianglesOf(geometry).slice(geometry.drawRange.start))
  }
  const [low, high] = [new Vector3(0, 1, 0), new Vector3(0, -1, 0)].map((way) => reachOf(shadowOf([CELL, 0]), way)[1])
  assert.deepEqual([low, high], [20, 20])
  const around = shadowOf([CELL, 0]).filter(({ y }) => y < 0)
  assert.ok(reachOf(around, new Vector3(1, 0, 0))[1] > 0.55)
  const plain = block()
  coarsenShadow(plain, CELL)
  assert.throws(() => { shareShadow([plain, twine()], CELL) }, /plain shadow/)
})
