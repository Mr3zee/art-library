import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BoxGeometry, Matrix4, MeshBasicMaterial, Vector3 } from 'three'
import type { ShelfUniforms } from '../materials/solidMaterial.ts'
import { reachOf } from '../picture/reach.ts'
import { IN_FRONT_MM, ShelfInstances } from './ShelfInstances.ts'

const OPENING: [bottom: number, top: number] = [100, 700]
const shelf: ShelfUniforms = { uRange: { value: OPENING }, uRow: { value: [220, 18] } }
/** The left edge of a door is at the origin, as in `buildLeaf`. */
const DOOR = { width: 200, height: 200, depth: 11 }

/** @returns the places of the drawn instances, and if the opening cuts each of them */
function drawn(size: { width: number; height: number; depth: number }, matrices: readonly Matrix4[]) {
  const { width, height, depth } = size
  const mesh = new ShelfInstances(new BoxGeometry(width, height, depth).translate(width / 2, height / 2, depth / 2), new MeshBasicMaterial(), 8, shelf, null)
  for (const [index, matrix] of matrices.entries()) mesh.setMatrixAt(index, matrix)
  mesh.setTotal(matrices.length)
  mesh.updateMatrixWorld()
  const inFront = mesh.geometry.getAttribute('inFront')
  return Array.from({ length: mesh.count }, (_, index) => {
    const place = new Vector3().setFromMatrixPosition(new Matrix4().fromArray(mesh.instanceMatrix.array, index * 16))
    const isCut = inFront.getX(index) === 0
    // The picture of the changed parts must know the same.
    assert.equal(reachOf(mesh)?.rangeOf?.(mesh, index) !== null, isCut)
    return { y: place.y, z: place.z, isCut }
  })
}

const LABEL = { width: 80, height: 17, depth: 2 }
const at = (y: number, z: number) => new Matrix4().makeTranslation(300, y, z)

void test('a label on a board is drawn only in the opening, and the opening cuts it', () => {
  assert.deepEqual(drawn(LABEL, [at(400, 0.2), at(40, 0.2), at(760, 0.2)]), [{ y: 400, z: Math.fround(0.2), isCut: true }])
})

void test('a label in the hand is drawn complete above, in, and below the opening', () => {
  assert.deepEqual(drawn(LABEL, [at(760, 82), at(400, 82), at(20, 229)]).map(({ y, isCut }) => [y, isCut]), [[760, false], [400, false], [20, false]])
})

void test('a label on its way between two boards doesn\'t show on the cornice', () => {
  assert.deepEqual(drawn(LABEL, [at(760, 23.3), at(760, IN_FRONT_MM - 1)]), [])
})

void test('a label without a size isn\'t drawn', () => {
  assert.deepEqual(drawn(LABEL, [at(400, 82).multiply(new Matrix4().makeScale(0, 0, 0))]), [])
})

void test('the opening cuts an open door also when its free edge is far in front', () => {
  const [left, right] = [at(-160, 0).multiply(new Matrix4().makeRotationY(-1.5)), at(-160, 0).multiply(new Matrix4().makeRotationY(1.5)).multiply(new Matrix4().makeTranslation(-DOOR.width, 0, 0))]
  assert.ok(new Vector3().setFromMatrixPosition(right).z > IN_FRONT_MM, 'the origin of the right door is at its free edge')
  assert.deepEqual(drawn(DOOR, [left, right]), [])
  const inside = [left, right].map((door) => new Matrix4().makeTranslation(0, 400, 0).multiply(door))
  assert.deepEqual(drawn(DOOR, inside).map(({ isCut }) => isCut), [true, true])
})

void test('a drawn label has its own name after a scroll and after another label went away', () => {
  const uniforms = { uRange: { value: [0, 250] } } as unknown as ShelfUniforms
  const mesh = new ShelfInstances(new BoxGeometry(10, 10, 1), new MeshBasicMaterial(), 5, uniforms, null)
  const lay = (keys: readonly string[]) => {
    for (const [index, key] of keys.entries()) {
      mesh.setMatrixAt(index, new Matrix4().makeTranslation(0, 'abcde'.indexOf(key) * -100, 0))
      mesh.setKeyAt(index, key)
    }
    mesh.setTotal(keys.length)
  }
  const drawnAt = (y: number) => {
    mesh.position.y = y
    mesh.updateMatrix()
    mesh.updateMatrixWorld()
    return Array.from({ length: mesh.count }, (_, at) => mesh.keyAt(at)).join('')
  }
  lay(['a', 'b', 'c', 'd', 'e'])
  assert.equal(drawnAt(200), 'abc')
  assert.equal(drawnAt(400), 'cde')
  lay(['a', 'b', 'd', 'e'])
  assert.equal(drawnAt(400), 'de')
})
