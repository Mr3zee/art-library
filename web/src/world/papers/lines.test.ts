import assert from 'node:assert/strict'
import { test } from 'node:test'
import { firstLines, nextLines } from './lines.ts'

const read = (id: string, isSaving = false, content = id) => ({ id, isSaving, isCrossed: false, content })
const crossed = (id: string, content: string) => ({ id, isSaving: false, isCrossed: true, content })
const show = (lines: { key: string; state: string }[]) => lines.map(({ key, state }) => `${key} ${state}`)

void test('a removed line stays at its place while it leaves, and a failure brings the same line back', () => {
  const first = firstLines([read('a'), read('b'), read('c')])
  const without = nextLines(first, [read('a'), read('c')])
  assert.deepEqual(show(without), ['a still', 'b leaving', 'c still'])
  assert.deepEqual(show(nextLines(without, [read('a'), read('b'), read('c')])), ['a still', 'b still', 'c still'])
  assert.deepEqual(show(nextLines(first, [read('b'), read('c')])), ['a leaving', 'b still', 'c still'])
})

void test('a new line keeps its key when the server gives it an ID', () => {
  const writing = nextLines(firstLines([read('a')]), [read('a'), read('unsaved', true, 'text')])
  assert.deepEqual(show(writing), ['a still', 'unsaved new'])
  const saved = nextLines(writing, [read('a'), read('b', false, 'text')])
  assert.deepEqual(show(saved), ['a still', 'unsaved new'])
  assert.equal(saved[1]?.read.id, 'b')
  // The next new line needs another key.
  assert.deepEqual(show(nextLines(saved, [read('a'), read('b', false, 'text'), read('unsaved', true)])), ['a still', 'unsaved new', 'unsaved+ new'])
})

void test('a line that the server refuses goes away without a stroke', () => {
  const writing = nextLines(firstLines([read('a')]), [read('a'), read('unsaved', true)])
  assert.deepEqual(show(nextLines(writing, [read('a')])), ['a still'])
})

void test('a crossed-out line stays the same line, also when it is written again', () => {
  const first = firstLines([read('a'), read('b'), read('c')])
  const preview = nextLines(first, [read('a'), crossed('unsaved', 'b'), read('c')])
  assert.deepEqual(show(preview), ['a still', 'b crossing', 'c still'])
  const saved = nextLines(preview, [read('a'), crossed('line', 'b'), read('c')])
  assert.deepEqual(show(saved), ['a still', 'b crossing', 'c still'])
  assert.deepEqual(show(nextLines(saved, [read('a'), read('d', false, 'b'), read('c')])), ['a still', 'b restoring', 'c still'])
  assert.deepEqual(show(nextLines(saved, [read('a'), read('c')])), ['a still', 'b leaving', 'c still'])
})

void test('the line "Not finished" and its crossed-out line change their places', () => {
  const first = firstLines([read('opinion', false, 'new'), crossed('line', 'old')])
  assert.deepEqual(show(nextLines(first, [read('opinion', false, 'old'), crossed('other', 'new')])), ['line restoring', 'opinion crossing'])
})

void test('two lines with the same text are two lines', () => {
  const first = firstLines([read('a', false, 'same'), read('b', false, 'same'), crossed('c', 'same')])
  assert.deepEqual(show(nextLines(first, [read('a', false, 'same'), crossed('d', 'same'), crossed('c', 'same')])), ['a still', 'b crossing', 'c still'])
  assert.deepEqual(show(nextLines(first, [read('a', false, 'same'), read('b', false, 'same')])), ['a still', 'b still', 'c leaving'])
})

void test('a text of another device comes as a new crossed-out line, and the read stays', () => {
  const first = firstLines([read('a', false, 'theirs')])
  const saved = nextLines(first, [read('a', false, 'mine')])
  assert.deepEqual(show(saved), ['a still'])
  assert.deepEqual(show(nextLines(saved, [read('a', false, 'mine'), crossed('line', 'theirs')])), ['a still', 'line new'])
})
