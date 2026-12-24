import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { FULL, SOFTWARE_MOTION, SOFTWARE_REST, SOFTWARE_REST_MS, SoftwareQuality, type Quality } from './quality.ts'

void test('a graphics card draws the same picture in a motion and at rest', () => {
  assert.deepEqual(FULL, { pixelRatio: 2, shadowSize: 2048, shadowEvery: 1, lightEvery: 1 })
})

void test('without a graphics card, a motion has few pixels, and more come only in a real pause', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const seen: Quality[] = []
  const software = new SoftwareQuality((quality) => seen.push(quality))
  software.frame(false)
  assert.ok(!software.isPending)
  software.frame(true)
  software.frame(false)
  mock.timers.tick(SOFTWARE_REST_MS - 1)
  assert.deepEqual(seen, [SOFTWARE_MOTION])
  assert.ok(software.isPending)
  mock.timers.tick(1)
  assert.deepEqual(seen, [SOFTWARE_MOTION, SOFTWARE_REST])
  assert.ok(!software.isPending)
  mock.timers.reset()
})

void test('behind the shutter, the picture of the rest comes at once', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const seen: Quality[] = []
  const software = new SoftwareQuality((quality) => seen.push(quality))
  software.frame(true, true)
  software.frame(false, true)
  mock.timers.tick(0)
  assert.deepEqual(seen, [SOFTWARE_MOTION, SOFTWARE_REST])
  mock.timers.reset()
})
