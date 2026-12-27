import { Mesh, type BufferGeometry, type Material } from 'three'
import { joinGeometries } from '../../objects/joinGeometries.ts'
import type { SolidPart } from '../../objects/SolidBuilder.ts'

/**
 * A mesh that throws the shadow of a simple form. A shadow is soft, so nobody sees the small parts in it, and each light draws it again.
 *
 * @param rough lies inside of `fine`, so it throws no shadow on it
 */
export function withRoughShadow(fine: BufferGeometry, rough: BufferGeometry, material: Material): Mesh {
  const mesh = new Mesh(joinGeometries([fine, rough]), material)
  const { geometry } = mesh
  const count = (fine.index ?? fine.getAttribute('position')).count
  geometry.setDrawRange(0, count)
  // The reader never sees the simple form, so the collision check doesn't look at it.
  geometry.userData['parts'] = fine.userData['parts'] as SolidPart[] | undefined
  mesh.castShadow = true
  mesh.onBeforeShadow = () => { geometry.setDrawRange(count, Infinity) }
  mesh.onAfterShadow = () => { geometry.setDrawRange(0, count) }
  fine.dispose()
  rough.dispose()
  return mesh
}
