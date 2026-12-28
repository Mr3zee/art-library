import assert from 'node:assert/strict'
import { test } from 'node:test'
import { jsonIn } from './markup.ts'

void test('JSON in an attribute comes back as it was', () => {
  const value = [{ of: "The crate's strip", why: 'a "word", 1 < 2 & 3 > 2, &amp;' }]
  const text = jsonIn(value)
  assert.ok(!text.includes("'"), 'A single quote ends the attribute.')
  // The browser reads the two entities, and nothing else changed.
  assert.deepEqual(JSON.parse(text.replaceAll('&#39;', "'").replaceAll('&amp;', '&')), value)
})
