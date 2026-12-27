import { Box3, BoxGeometry, MeshStandardMaterial, type BufferAttribute } from 'three'
import { expect, test } from 'vitest'
import { buildDome } from './bellForm.ts'
import { shadowBox, turnedShadow, withPlainShadow } from './plainShadow.ts'

test('only the piece shows in the picture, and only its plain form throws the shadow', () => {
  const mesh = withPlainShadow(new BoxGeometry(4, 4, 4, 3, 3, 3), [shadowBox(new Box3().setFromArray([-1, -1, -1, 1, 1, 1]))], new MeshStandardMaterial())
  const { drawRange } = mesh.geometry
  const seen = 6 * 9 * 2 * 3
  expect(drawRange).toEqual({ start: 0, count: seen })
  Reflect.apply(mesh.onBeforeShadow, mesh, [])
  expect(mesh.geometry.drawRange.start).toBe(seen)
  Reflect.apply(mesh.onAfterShadow, mesh, [])
  expect(mesh.geometry.drawRange).toEqual({ start: 0, count: seen })
})

test('the shadow of the bell has the size of its dome and is inside of it', () => {
  const dome = buildDome().build()
  const [whole, plain] = [dome, turnedShadow(dome)].map((form) => new Box3().setFromBufferAttribute(form.getAttribute('position') as BufferAttribute))
  if (!whole || !plain) throw new Error('A form is missing.')
  expect(whole.containsBox(plain)).toBe(true)
  expect(whole.max.x - plain.max.x).toBeLessThan(1)
  expect(whole.max.y - plain.max.y).toBeLessThan(1.5)
})
