import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { steadyPage } from './steadyPage.ts'

/** A new page, as after a load. */
function load() {
  class WebGL2RenderingContext {
    readonly SYNC_STATUS = 1
    readonly SIGNALED = 2
    finished = 0
    finish() { this.finished++ }
    getSyncParameter(...[, name]: [unknown, number]) { return name === this.SYNC_STATUS ? 0 : 7 }
  }
  const timers: { run: () => void; due: number }[] = []
  const page = {
    WebGL2RenderingContext, Uint8Array, crypto: { getRandomValues: (values: Uint8Array) => values },
    setTimeout: (run: () => void, due: number) => timers.push({ run, due }), clearTimeout: () => undefined,
    requestIdleCallback: (run: () => void) => { run(); return 0 }, cancelIdleCallback: () => undefined, window: {} as unknown, random: () => 0,
  }
  page.window = page
  runInNewContext(`(${steadyPage.toString()})(); random = Math.random`, page)
  return { page, timers }
}

void test('two loads of a page have the same random numbers, and they differ from each other', () => {
  const read = () => {
    const { page } = load()
    return [page.random(), page.random(), ...page.crypto.getRandomValues(new Uint8Array(8))]
  }
  const [first, second] = [read(), read()]
  assert.deepEqual(first, second)
  assert.ok(new Set(first).size > 7)
})

void test('the work for an idle browser is a timer of the page', () => {
  const { page, timers } = load()
  let count = 0
  page.requestIdleCallback(() => { count++ })
  assert.equal(count, 0)
  timers[0]?.run()
  assert.equal(count, 1)
})

void test('a question whether the graphics card is ready waits for it', () => {
  const card = new (load().page.WebGL2RenderingContext)()
  assert.equal(card.getSyncParameter(null, card.SYNC_STATUS), card.SIGNALED)
  assert.equal(card.finished, 1)
  assert.equal(card.getSyncParameter(null, 5), 7)
})
