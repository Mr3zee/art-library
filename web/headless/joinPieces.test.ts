import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BoxGeometry, MeshBasicMaterial } from 'three'
import { joinPieces, rangesOf } from '../src/world/joinPieces.ts'
import { withPlainShadow } from '../src/world/objects/plainShadow.ts'
import type { Piece } from '../src/world/rooms/RoomDescription.ts'

const [wood, brass] = [new MeshBasicMaterial(), new MeshBasicMaterial()]
const piece = (name: string, options: Partial<Piece> = {}): Piece => ({ geometry: new BoxGeometry(), material: wood, name, ...options })
const namesOf = (pieces: readonly Piece[]) => joinPieces(pieces).map(({ name }) => name)

void test('pieces of one material are one piece, with the name of the first one', () => {
  const [whole, ...others] = joinPieces([piece('column'), piece('table'), piece('foot')])
  assert.equal(others.length, 0)
  assert.ok(whole)
  assert.equal(whole.name, 'column')
  assert.equal(whole.geometry.getAttribute('position').count, 3 * new BoxGeometry().getAttribute('position').count)
})

void test('a piece that the room draws in another way stays alone', () => {
  const others: Partial<Piece>[] = [{ material: brass }, { castsShadow: false }, { receivesShadow: false }, { shadowCell: 4 }, { order: 2 }]
  for (const options of others) assert.deepEqual(namesOf([piece('one'), piece('other', options)]), ['one', 'other'], JSON.stringify(Object.keys(options)))
})

void test('a value that is the same as the default doesn’t keep two pieces apart', () => {
  assert.deepEqual(namesOf([piece('one'), piece('other', { castsShadow: true, receivesShadow: true })]), ['one'])
})

void test('a piece for both goes to the reader and to a guest, because the room shows only one of them', () => {
  const joined = joinPieces([piece('own', { onlyFor: 'reader' }), piece('visit', { onlyFor: 'guest' }), piece('both')])
  assert.deepEqual(joined.map(({ name, onlyFor, geometry }) => [name, onlyFor, rangesOf(geometry, 'both').length]), [['own', 'reader', 1], ['visit', 'guest', 1]])
})

void test('a piece that only the reader has doesn’t take a piece for both away from a guest', () => {
  assert.deepEqual(joinPieces([piece('own', { onlyFor: 'reader' }), piece('both')]).map(({ name, onlyFor }) => [name, onlyFor]), [['both', undefined], ['own', 'reader']])
})

void test('a joined geometry says where each of its pieces is', () => {
  const [whole] = joinPieces([piece('column'), piece('table'), piece('column')])
  assert.ok(whole)
  assert.deepEqual(rangesOf(whole.geometry, 'table'), [{ name: 'table', of: undefined, start: 36, count: 36 }])
  assert.deepEqual(rangesOf(whole.geometry, 'column').map(({ start }) => start), [0, 72])
  assert.deepEqual(rangesOf(new BoxGeometry(), 'table'), [])
})

void test('the catalog still finds the joined pieces of a mesh with a plain shadow', () => {
  const [whole] = joinPieces([piece('column'), piece('table')])
  assert.ok(whole)
  const mesh = withPlainShadow(whole.geometry, [new BoxGeometry()], wood)
  assert.deepEqual(rangesOf(mesh.geometry, 'table'), rangesOf(whole.geometry, 'table'))
  assert.equal(rangesOf(mesh.geometry, 'table').length, 1)
})
