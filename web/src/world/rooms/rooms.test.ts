import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const world = new URL('../', import.meta.url)

/** The folder of a room, its script, or a decision that depends on the ID or the wing of the room. */
const NAMES = [/rooms\/\w+\//, /\bbookRoom\b/, /\bfirstRoom\b(?=[^\n]*[!=]==)/, /\bdescription\.(id|wing)\b\s*[!=]==/, /\bwing\b\s*[!=]==/, /[!=]==\s*'(books|films|games|BOOKS|VIDEO|GAMES)'/]

void test('the engine never asks which room it draws', () => {
  const files = readdirSync(world, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.') && !file.startsWith('rooms/'))
  assert.ok(files.length > 100)
  const found = files.flatMap((file) =>
    readFileSync(new URL(file, world), 'utf8')
      .split('\n')
      .flatMap((line, index) => (NAMES.some((name) => name.test(line)) ? [`${file}:${String(index + 1)} ${line.trim()}`] : [])),
  )
  assert.deepEqual(found, [], 'Put the difference into `RoomDescription`, so the next room can have another value.')
})
