import assert from 'node:assert/strict'
import { test } from 'node:test'
import { after, follow, type EnvelopeFacts, type EnvelopeStage } from './envelopeStage.ts'

const WRITE: EnvelopeFacts = { action: 'WRITE', isAsked: true, isBusy: false, hasSheet: false, isWritten: false, hasLink: false }
const CANCEL: EnvelopeFacts = { ...WRITE, action: 'CANCEL', hasLink: true }

/** All stages until the envelope waits for the administrator, or is gone. */
function run(from: EnvelopeStage, facts: EnvelopeFacts): (EnvelopeStage | null)[] {
  const way: (EnvelopeStage | null)[] = []
  let stage: EnvelopeStage | null = from
  while (stage !== null) {
    const now: EnvelopeStage = follow(stage, facts)
    const next: EnvelopeStage | null = now === stage ? after(stage, facts) : now
    if (next === stage) return way
    way.push(next)
    stage = next
  }
  return way
}

void test('a blank envelope opens and waits, and a way back brings it to the rack without a seal', () => {
  assert.deepEqual(run('coming', WRITE), ['opening', 'open'])
  assert.deepEqual(run('open', { ...WRITE, isAsked: false }), ['folding', 'leaving', null])
})

void test('an envelope with a link stays open until its sheet is closed, and then it always gets its seal', () => {
  const written = { ...WRITE, isAsked: false, hasSheet: true, isWritten: true, hasLink: true }
  assert.deepEqual(run('open', written), [])
  assert.deepEqual(run('open', { ...written, hasSheet: false }), ['folding', 'sealing', 'leaving', null])
})

void test('an envelope tears only after the server has no link any more', () => {
  assert.deepEqual(run('coming', CANCEL), ['asking'])
  assert.deepEqual(run('asking', { ...CANCEL, isBusy: true }), [])
  assert.deepEqual(run('asking', { ...CANCEL, isAsked: false, hasLink: false }), ['tearing', null])
  assert.deepEqual(run('asking', { ...CANCEL, isAsked: false }), ['leaving', null])
})

void test('no answer of the server stops a motion on its way', () => {
  for (const stage of ['coming', 'opening', 'folding', 'sealing', 'leaving', 'tearing'] as const) {
    for (const facts of [WRITE, CANCEL, { ...WRITE, isAsked: false }, { ...CANCEL, isAsked: false, hasLink: false }]) assert.equal(follow(stage, facts), stage)
  }
})
