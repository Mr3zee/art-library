import assert from 'node:assert/strict'
import { afterEach, beforeEach, mock, test } from 'node:test'
import type { BookView } from 'art-library-client'

Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => ({}) }) } })
const { LinesAhead } = await import('./LinesAhead.ts')

const PAUSE_MS = 30
const nothing = () => undefined

beforeEach(() => { mock.timers.enable({ apis: ['setTimeout'] }) })
afterEach(() => { mock.timers.reset(); mock.restoreAll() })

void test('a part of the work at rest draws only a few pictures, also when the clock nearly stands still', () => {
  mock.method(performance, 'now', () => 0)
  let left = 15
  const lines = new LinesAhead([], () => false, () => left > 0 && left-- > 0, nothing)
  lines.start([])
  const parts: number[] = []
  for (let before = left; left > 0 && parts.length < 20; before = left) {
    mock.timers.tick(PAUSE_MS)
    parts.push(before - left)
  }
  assert.deepEqual(parts, [4, 4, 4, 3])
})

void test('a part ends after its time, and the lines of the books come after the pictures', () => {
  let now = 0
  mock.method(performance, 'now', () => now)
  const log: string[] = []
  let left = 2
  const lines = new LinesAhead([], () => false, () => {
    if (left === 0) return false
    left--
    now += 3
    log.push('picture')
    return true
  }, () => { now += 3; log.push('lines') })
  lines.start(['one', 'two', 'three'] as unknown as BookView[])
  mock.timers.tick(PAUSE_MS)
  assert.deepEqual(log, ['picture', 'picture'])
  mock.timers.tick(PAUSE_MS)
  assert.deepEqual(log, ['picture', 'picture', 'lines', 'lines'])
})
