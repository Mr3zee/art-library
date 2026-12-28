import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shareOver } from './pose.ts'

void test('a thing goes to the side only when it is over the edge', () => {
  const [edge, from, to] = [215, 60, 406]
  let before = 0
  for (let way = 0; way <= 1.0001; way += 0.01) {
    const share = shareOver(edge, Math.min(1, way), from, to)
    if (from + (to - from) * way < edge) assert.equal(share, 0)
    assert.ok(share >= before && share - before < 0.03, 'It goes to the side without a jump.')
    before = share
  }
  assert.equal(before, 1)
})

void test('a thing that starts over the edge goes straight', () => {
  assert.equal(shareOver(215, 0.3, 215, 406), 0.3)
  assert.equal(shareOver(-Infinity, 0.3, 60, 406), 0.3)
})
