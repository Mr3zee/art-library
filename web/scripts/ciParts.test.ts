import assert from 'node:assert/strict'
import { test } from 'node:test'
import { learn, namesOf, readLog, split, toTestList } from './ciParts.ts'

const timesOf = (times: Record<string, number>) => new Map(Object.entries(times))

void test('the parts need about the same time, and each test is in one of them', () => {
  const times = timesOf({ 'a › long': 100, 'a › b › short': 10, 'c › one': 50, 'c › two': 60 })
  const parts = split([...times.keys()], times, 2)
  assert.deepEqual(parts.map(({ seconds }) => seconds), [110, 110])
  assert.deepEqual(parts.flatMap(({ tests }) => tests).sort(), [...times.keys()].sort())
})

void test('new tests go to all parts, with the average time of their file', () => {
  const times = timesOf({ 'slow › known': 100, 'fast › known': 10 })
  const added = Array.from({ length: 20 }, (_, index) => `slow › new ${String(index)}`)
  const parts = split([...[...times.keys()], ...added], times, 3)
  assert.deepEqual(parts.map(({ tests }) => tests.filter((each) => each.includes('new')).length).sort(), [6, 7, 7])
  // A new file has the average of all tests.
  assert.equal(split(['slow › known', 'fast › known', 'new › one'], times, 1)[0]?.seconds, 165)
})

void test('the order of the list changes nothing, because each runner makes its own split', () => {
  const tests = ['b › two', 'a › one', 'c › three', 'a › four']
  assert.deepEqual(split(tests, new Map(), 2), split([...tests].reverse(), new Map(), 2))
})

void test('a test has its file and all its titles', () => {
  const suite = { suites: [{ title: 'a.spec.ts', specs: [], suites: [{ title: 'group', specs: [{ title: 'one', file: '', line: 1, tags: [], tests: [] }] }] }] }
  assert.deepEqual(namesOf(suite), ['a.spec.ts › group › one'])
  assert.equal(toTestList(['a.spec.ts › group › one'], 'chromium'), '[chromium] › a.spec.ts › group › one\n')
  assert.throws(() => toTestList(['a.spec.ts › from a›b'], 'chromium'), /can't select/)
})

void test('the times come from the log of a run, without the speed of the runner', () => {
  const line = (job: number, text: string) => `room (${String(job)})\tTest the room\t2026-12-25T23:15:20.1Z   ${text}`
  const log = [
    line(1, '✓   1 [chromium] › scale/a.spec.ts:8:1 › group › one: x (y) (20.0s)'),
    line(1, '✓   2 [chromium] › scale/a.spec.ts:9:1 › new (1.0m)'),
    line(1, '✘   3 [chromium] › scale/a.spec.ts:9:1 › failed (10.0m)'),
    line(2, '✓   1 [chromium] › scale/b.spec.ts:9:1 › known (500ms)'),
  ].join('\n')
  const jobs = readLog(log)
  assert.deepEqual([...jobs.values()], [timesOf({ 'a.spec.ts › group › one: x (y)': 20, 'a.spec.ts › new': 60 }), timesOf({ 'b.spec.ts › known': 0.5 })])
  const old = timesOf({ 'a.spec.ts › group › one: x (y)': 10, 'b.spec.ts › known': 1, 'b.spec.ts › removed': 5 })
  // The first runner needs twice the time of a usual one, so the new test has 30 s there.
  assert.deepEqual(learn(old, jobs.values(), ['a.spec.ts › new', 'a.spec.ts › group › one: x (y)', 'b.spec.ts › known']), timesOf({
    'a.spec.ts › group › one: x (y)': 10, 'a.spec.ts › new': 30, 'b.spec.ts › known': 1,
  }))
})
