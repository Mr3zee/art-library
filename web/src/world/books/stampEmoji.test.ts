import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EMOJI, inkOf, toInk } from './stampEmoji.ts'

/** A picture of one row. @param colors the red, green, blue, and alpha of each pixel */
const row = (...colors: [number, number, number, number][]) => ({ data: new Uint8ClampedArray(colors.flat()), width: colors.length, height: 1 })
const alphas = ({ data, width }: ReturnType<typeof row>) => Array.from({ length: width }, (_, at) => data[at * 4 + 3] ?? 0)

void test('only the lines with emoji get a stamp', () => {
  for (const text of ['🐈‍⬛ Night', '❤️', '🇳🇴 Atlas', '1️⃣']) assert.match(text, EMOJI, text)
  for (const text of ['1984', 'Ångström', 'Преступление', '三体', 'هذا', 'C# & *']) assert.doesNotMatch(text, EMOJI, text)
})

void test('a dark place of an emoji has more ink than a light one, and black letters stay as they are', () => {
  assert.equal(inkOf(1, 0, 0), 1)
  assert.ok(inkOf(1, 0.9, 0) < 0.4)
  assert.ok(inkOf(1, 0.9, 0) > 0.1, 'also a white place shows that it is there')
  const picture = row([0, 0, 0, 255], [0, 0, 0, 255], [0, 0, 0, 255])
  toInk(picture)
  assert.deepEqual(alphas(picture), [255, 255, 255])
})

void test('a line between two colors stays visible in one ink, and nothing comes around the picture', () => {
  const picture = row([0, 0, 0, 0], [250, 230, 90, 255], [250, 230, 90, 255], [250, 230, 90, 255], [120, 20, 20, 255], [120, 20, 20, 255], [120, 20, 20, 255], [0, 0, 0, 0])
  toInk(picture)
  const [before, , light, line, , dark, , after] = alphas(picture) as [number, number, number, number, number, number, number, number]
  assert.deepEqual([before, after], [0, 0])
  assert.ok(line > light * 1.5, 'the line')
  assert.ok(dark > light * 1.5, 'the dark color')
})
