import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BufferGeometry, CylinderGeometry, Matrix4, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import { receiverBody } from '../rooms/films/phoneForm.ts'
import { coarsenShadow, coarseTriangles, withRoughShadow } from './shadowForm.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { turned } from './turned.ts'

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

const built = (rough: boolean) => {
  const builder = new SolidBuilder()
  builder.add(receiverBody(rough ? { steps: 10, around: 16 } : undefined), new Matrix4())
  return builder.build()
}

void test('the reader sees the fine form, and the lights see the simple one', () => {
  const [fine, rough] = [built(false), built(true)]
  const [seen, dark] = [fine.index?.count ?? 0, rough.index?.count ?? 0]
  assert.ok(dark * 5 < seen, `${String(dark)} of ${String(seen)}`)
  const mesh = withRoughShadow(fine, rough, new MeshStandardMaterial())
  const { geometry } = mesh
  assert.deepEqual([geometry.drawRange.start, geometry.drawRange.count], [0, seen])
  assert.equal(geometry.index?.count, seen + dark)
  call(mesh, 'onBeforeShadow')
  assert.equal(geometry.drawRange.start, seen)
  call(mesh, 'onAfterShadow')
  assert.deepEqual([geometry.drawRange.start, geometry.drawRange.count], [0, seen])
  assert.equal(geometry.userData['parts'], fine.userData['parts'])
})
