import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, BoxGeometry, MeshStandardMaterial, type BufferAttribute, type BufferGeometry } from 'three'
import { buildDome } from './bellForm.ts'
import { receiverBody } from '../rooms/films/phoneForm.ts'
import { at } from './parts.ts'
import { shadowBox, turnedShadow, withPlainShadow } from './plainShadow.ts'
import { SolidBuilder } from './SolidBuilder.ts'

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
