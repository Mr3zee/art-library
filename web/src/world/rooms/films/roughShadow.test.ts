import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MeshStandardMaterial, type Mesh } from 'three'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { at } from '../../objects/parts.ts'
import { receiverBody } from './phoneForm.ts'
import { withRoughShadow } from './roughShadow.ts'

const built = (rough: boolean) => {
  const builder = new SolidBuilder()
  builder.add(receiverBody(rough ? { steps: 10, around: 16 } : undefined), at(0, 0, 0))
  return builder.build()
}
const call = (mesh: Mesh, name: 'onBeforeShadow' | 'onAfterShadow') => { (mesh[name] as () => void)() }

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
