import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planWait, type WaitFacts } from './waitSign.ts'

const asking: WaitFacts = { isGoing: true, isAtSet: true, hasAnswer: false, refusal: null }
const refusal = { text: 'Nobody answers.', canTryAgain: true }

void test('the door has the wait and each reason when the set has not', () => {
  for (const facts of [{}, { refusal }, { hasAnswer: true }]) assert.equal(planWait({ ...asking, isAtSet: false, ...facts }), 'door')
})

void test('at the set, the door waits until the set gives the visit away, also after an answer', () => {
  assert.deepEqual(planWait(asking), { kind: 'asks' })
  assert.deepEqual(planWait({ ...asking, hasAnswer: true }), { kind: 'answers' })
  assert.deepEqual(planWait({ ...asking, refusal }), { kind: 'refuses', reason: 'Nobody answers.', canTryAgain: true })
})

void test('without a visit, there is no door and no sign', () => {
  for (const isAtSet of [true, false]) assert.equal(planWait({ ...asking, isAtSet, isGoing: false, refusal, hasAnswer: true }), null)
})
