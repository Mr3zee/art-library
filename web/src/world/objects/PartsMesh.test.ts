import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Matrix4, Mesh, PlaneGeometry } from 'three'
import { PartsMesh } from './PartsMesh.ts'

const create = () => new PartsMesh([
  [{ geometry: new PlaneGeometry(2, 2), slot: 'case' }, { geometry: new PlaneGeometry(1, 1).translate(0, 0, 1), slot: 'name' }],
  [{ geometry: new PlaneGeometry(4, 4), slot: 'case' }],
])
const pointsOf = ({ geometry }: PartsMesh, name: 'position' | 'spread', from: number, to: number) => {
  const list = geometry.getAttribute(name)
  return Array.from({ length: to - from }, (_, at) => [list.getX(from + at), list.getY(from + at)])
}

void test('a part moves alone', () => {
  const mesh = create()
  const others = pointsOf(mesh, 'position', 8, 12)
  assert.equal(mesh.place(0, new Matrix4().makeTranslation(10, 0, 0)), true)
  assert.deepEqual(pointsOf(mesh, 'position', 0, 4), [[9, 1], [11, 1], [9, -1], [11, -1]])
  assert.deepEqual(pointsOf(mesh, 'position', 8, 12), others)
})

void test('the grain moves with its part', () => {
  const mesh = create()
  const before = pointsOf(mesh, 'spread', 0, 8)
  mesh.place(0, new Matrix4().makeTranslation(50, 0, 0))
  assert.deepEqual(pointsOf(mesh, 'spread', 0, 8), before)
  assert.ok(before.flat().every((value) => value > 0))
})

void test('the same place again writes nothing', () => {
  const mesh = create()
  const place = new Matrix4().makeRotationY(1)
  assert.deepEqual([mesh.place(0, place), mesh.place(0, place.clone())], [true, false])
})

void test('a part that isn\'t there has no size, and it comes back whole', () => {
  const mesh = create()
  const before = pointsOf(mesh, 'position', 0, 8)
  mesh.place(0, null)
  assert.ok(pointsOf(mesh, 'position', 0, 8).flat().every((value) => value === 0))
  mesh.place(0, new Matrix4())
  assert.deepEqual(pointsOf(mesh, 'position', 0, 8), before)
})

void test('a hidden piece has no size at the place of its part, and it comes back whole', () => {
  const mesh = create()
  const place = new Matrix4().makeTranslation(10, 0, 0)
  mesh.place(0, place)
  const before = pointsOf(mesh, 'position', 0, 8)
  mesh.show(0, 'name', false)
  assert.equal(mesh.place(0, place), true)
  assert.deepEqual(pointsOf(mesh, 'position', 0, 8), [...before.slice(0, 4), ...Array.from({ length: 4 }, () => [10, 0])])
  mesh.show(0, 'name', true)
  mesh.place(0, place)
  assert.deepEqual(pointsOf(mesh, 'position', 0, 8), before)
})

void test('only the pieces with a shadow are in the shadow picture, and all are in the room', () => {
  const parts = new PartsMesh([1, 2].map(() => [{ geometry: new PlaneGeometry(1, 1), slot: 'name' }, { geometry: new PlaneGeometry(2, 2), slot: 'case', hasShadow: true }]))
  const mesh = new Mesh(parts.geometry)
  parts.castShadow(mesh)
  const sizes = () => {
    const { start, count } = parts.geometry.drawRange
    const corners = [...(parts.geometry.index?.array ?? [])].slice(start, Math.min(start + count, 1e6))
    return new Set(corners.map((corner) => Math.abs(parts.geometry.getAttribute('position').getX(corner))))
  }
  const call = (when: 'onBeforeShadow' | 'onAfterShadow') => { (mesh as unknown as Record<typeof when, () => void>)[when]() }
  call('onBeforeShadow')
  assert.deepEqual([...sizes()], [1])
  call('onAfterShadow')
  assert.deepEqual([...sizes()].sort(), [0.5, 1])
})

void test('a piece shows its own place of the picture', () => {
  const mesh = create()
  mesh.dress(0, 'name', [0.5, 0.25, 0.1, 0.2])
  const rects = mesh.geometry.getAttribute('pictureRect')
  const shown = Array.from({ length: rects.count }, (_, at) => [rects.getX(at), rects.getW(at)].map((value) => Math.round(value * 1000) / 1000).join())
  assert.deepEqual(shown, [...Array<string>(4).fill('0,0'), ...Array<string>(4).fill('0.5,0.2'), ...Array<string>(4).fill('0,0')])
})

void test('the last parts cost no triangles while they are away', () => {
  const mesh = create()
  mesh.settle()
  assert.equal(mesh.geometry.drawRange.count, 18)
  mesh.place(1, null)
  mesh.settle()
  assert.equal(mesh.geometry.drawRange.count, 12)
  mesh.bend(1, () => undefined)
  mesh.settle()
  assert.equal(mesh.geometry.drawRange.count, 18)
})
