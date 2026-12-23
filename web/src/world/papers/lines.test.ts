import assert from 'node:assert/strict'
import { test } from 'node:test'
import { firstLines, nextLines } from './lines.ts'

const read = (id: string, isSaving = false) => ({ id, isSaving })
const show = (lines: { key: string; state: string }[]) => lines.map(({ key, state }) => `${key} ${state}`)

void test('a removed line stays at its place while it leaves, and an undo brings the same line back', () => {
  const first = firstLines([read('a'), read('b'), read('c')])
  const without = nextLines(first, [read('a'), read('c')])
  assert.deepEqual(show(without), ['a still', 'b leaving', 'c still'])
  assert.deepEqual(show(nextLines(without, [read('a'), read('b'), read('c')])), ['a still', 'b still', 'c still'])
  assert.deepEqual(show(nextLines(first, [read('b'), read('c')])), ['a leaving', 'b still', 'c still'])
})

void test('a new line keeps its key when the server gives it an ID', () => {
  const writing = nextLines(firstLines([read('a')]), [read('a'), read('unsaved', true)])
  assert.deepEqual(show(writing), ['a still', 'unsaved new'])
  const saved = nextLines(writing, [read('a'), read('b')])
  assert.deepEqual(show(saved), ['a still', 'unsaved new'])
  assert.equal(saved[1]?.read.id, 'b')
  // The next new line needs another key.
  assert.deepEqual(show(nextLines(saved, [read('a'), read('b'), read('unsaved', true)])), ['a still', 'unsaved new', 'unsaved+ new'])
})

void test('a line that the server refuses goes away without a stroke', () => {
  const writing = nextLines(firstLines([read('a')]), [read('a'), read('unsaved', true)])
  assert.deepEqual(show(nextLines(writing, [read('a')])), ['a still'])
})
