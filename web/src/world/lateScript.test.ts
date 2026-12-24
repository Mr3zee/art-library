import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createLateScript } from './lateScript.ts'

const settle = () => new Promise((resolve) => setImmediate(resolve))

void test('a script loads one time, and it tells each change', async () => {
  let starts = 0
  const script = createLateScript(() => Promise.resolve(++starts))
  const seen: string[] = []
  const stop = script.subscribe(() => { seen.push(script.read().phase) })
  assert.equal(script.read().phase, 'none')
  script.load()
  script.load()
  await settle()
  script.load()
  assert.equal(starts, 1)
  assert.deepEqual(seen, ['loading', 'ready'])
  assert.deepEqual(script.read(), { phase: 'ready', module: 1 })
  stop()
})

void test('after a failure, the next call tries again', async () => {
  let starts = 0
  const script = createLateScript(() => (++starts === 1 ? Promise.reject(new Error('offline')) : Promise.resolve('book')))
  script.load()
  await settle()
  assert.equal(script.read().phase, 'failed')
  script.load()
  await settle()
  assert.deepEqual(script.read(), { phase: 'ready', module: 'book' })
})
