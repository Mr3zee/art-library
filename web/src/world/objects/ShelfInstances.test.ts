import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BoxGeometry, Matrix4, MeshBasicMaterial } from 'three'
import type { ShelfUniforms } from '../materials/solidMaterial.ts'
import { ShelfInstances } from './ShelfInstances.ts'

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
