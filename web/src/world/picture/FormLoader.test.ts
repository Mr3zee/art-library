import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BoxGeometry, BufferAttribute, BufferGeometry, Group, Mesh } from 'three'
import { formsOf, newOf, PART_BYTES, partsOf, pointsOf, trianglesOf } from './FormLoader.ts'

const form = (points: number, corners = 0) => {
  const geometry = new BufferGeometry()
  for (const name of ['position', 'normal']) geometry.setAttribute(name, new BufferAttribute(new Float32Array(points * 3), 3))
  if (corners > 0) geometry.setIndex(new BufferAttribute(new Uint16Array(corners), 1))
  return geometry
}

void test('a part of the forms is below the limit, and only a longer list of numbers is alone in its part', () => {
  const forms = [form(20_000, 60_000), form(40_000, 90_000), form(100, 300), form(100)]
  const parts = partsOf([...pointsOf(forms), ...trianglesOf(forms)])
  for (const part of parts) assert.ok(part.length === 1 || part.reduce((sum, { bytes }) => sum + bytes, 0) <= PART_BYTES)
  assert.equal(parts.flat().reduce((sum, { bytes }) => sum + bytes, 0), 2 * 12 * (20_000 + 40_000 + 200) + 2 * (60_000 + 90_000 + 300))
})

void test('hidden things count too, and a form of two things comes one time', () => {
  const [group, shared] = [new Group(), new BoxGeometry()]
  const hidden = new Mesh(new BoxGeometry())
  hidden.visible = false
  group.add(new Mesh(shared), hidden)
  assert.deepEqual(formsOf([group, new Mesh(shared)]), [shared, hidden.geometry])
})

void test('the graphics card gets only what it does not have, and a changed list of numbers goes again alone', () => {
  const geometry = form(10, 30)
  const steps = [...pointsOf([geometry]), ...trianglesOf([geometry])]
  const { position, normal } = geometry.attributes
  const sent = new WeakMap<object, number>([[position, 0], [normal, 0], [geometry, 0]])
  assert.deepEqual(newOf(steps, new WeakMap()), steps)
  assert.deepEqual(newOf(steps, sent), [])
  normal.needsUpdate = true
  assert.deepEqual(newOf(steps, sent).map(({ numbers }) => numbers), [normal])
})
