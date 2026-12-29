import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { canPrepareAhead, REST_MS, RestGate } from './roomAhead.ts'

const settle = () => new Promise((resolve) => setImmediate(resolve))

/** Moves the time in the steps of a clock, so that each wait can start the next one. */
async function pass({ mock }: TestContext, milliseconds: number) {
  for (let time = 0; time < milliseconds; time += 50) {
    mock.timers.tick(50)
    await settle()
  }
}

/** Watches a promise. */
function watch(promise: Promise<boolean>) {
  const seen: { answer: boolean | null } = { answer: null }
  void promise.then((answer) => { seen.answer = answer })
  return seen
}

void test('a laptop and a desktop prepare the next room, and a small device waits for the reader', () => {
  assert.equal(canPrepareAhead(true, undefined), true, 'Firefox and Safari don\'t tell the memory.')
  assert.equal(canPrepareAhead(true, 8), true)
  assert.equal(canPrepareAhead(true, 4), true)
  assert.equal(canPrepareAhead(true, 2), false)
  assert.equal(canPrepareAhead(false, undefined), false)
  assert.equal(canPrepareAhead(false, 8), false)
})

void test('the work starts after a time without a break', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  let isAtRest = true
  const gate = new RestGate(() => isAtRest)
  const start = watch(gate.settle())
  await pass(context, REST_MS - 500)
  isAtRest = false
  await pass(context, 500)
  isAtRest = true
  await pass(context, REST_MS - 500)
  assert.equal(start.answer, null, 'The motion starts the time again.')
  await pass(context, 750)
  assert.equal(start.answer, true)
})

void test('a part waits while the reader does something, and no part waits at rest', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  let isAtRest = true
  const gate = new RestGate(() => isAtRest)
  assert.equal(await gate.pass(), true)
  isAtRest = false
  const part = watch(gate.pass())
  await pass(context, 10 * REST_MS)
  assert.equal(part.answer, null)
  isAtRest = true
  await pass(context, REST_MS + 250)
  assert.equal(part.answer, true)
})

void test('the work goes on at once when the reader wants the room, and it ends when nobody needs it', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  const [wanted, unwanted] = [new RestGate(() => false), new RestGate(() => false)]
  const parts = [watch(wanted.pass()), watch(unwanted.pass())]
  wanted.hurry()
  unwanted.close()
  await settle()
  assert.deepEqual(parts.map(({ answer }) => answer), [true, false])
  assert.equal(await wanted.pass(), true)
  unwanted.hurry()
  assert.equal(await unwanted.pass(), false)
})
