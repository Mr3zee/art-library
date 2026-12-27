import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { reasonOf, type Seen, type Step } from './review.ts'

const step = (stamp: string, changed: Seen[] = [], added: Seen[] = [], note?: string): Step => ({ stamp, build: `build ${stamp}`, changed, added, ...(note === undefined ? {} : { note }) })
const still = (of: string, view: Seen['view'], light: Seen['light'] = 'day'): Seen => ({ of, view, light })
const alone = () => 1

void test('a mark holds on each stamp since which the element looks the same', () => {
  const history = [step('a'), step('b', [still('Open', 'near')]), step('c', [], [], 'The rack is around it'), step('d')]
  assert.deepEqual(['b', 'c', 'd'].map((stamp) => reasonOf(history, stamp, alone)), [null, null, null])
  assert.equal(reasonOf(history, 'a', alone), 'Changed since the pictures of a: "Open" (near by day).')
  assert.equal(reasonOf(history, 'z', alone), 'The page has no data about the pictures of your review (z).')
})

void test('the reason names all pictures since the mark, and what is new', () => {
  const history = [step('a'), step('b', [still('Open', 'front'), still('Open', 'front', 'night'), still('Opens', 'motion')], [still('Shut', 'side')]), step('c', [still('Open', 'near'), still('Shut', 'side')], [], 'another view')]
  assert.equal(reasonOf(history, 'a', () => 3), 'Changed since the pictures of a: "Open" (front, near by day; front by night), the motion "Opens". New since the pictures of a: "Shut" (side by day). Note: another view. In the same build, 2 other elements changed too.')
  assert.equal(reasonOf([step('a'), step('b', [still('Open', 'front'), still('Open', 'front', 'night')])], 'a', () => 2), 'Changed since the pictures of a: "Open" (front, by day and night). In the same build, 1 other element changed too.')
})

void test('the page can run the function without its module', () => {
  assert.equal(runInNewContext(`(${reasonOf.toString()})([{ stamp: 'a', build: '', changed: [], added: [] }], 'a', () => 1)`), null)
})
