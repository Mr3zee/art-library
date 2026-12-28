import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { ELEMENTS } from './elements.ts'
import { anchorOf, rankOf, TERMS } from './terms.ts'

const ALL = Object.values(TERMS).flat()
const byId = new Map(ELEMENTS.map((element) => [element.id, element]))
const twice = (all: readonly string[]) => all.filter((each, index) => all.indexOf(each) !== index)

void test('each link of the dictionary goes to an element', () => {
  const lost = ALL.flatMap(({ name, elements = [], shownIn = [], picture }) => [...elements, ...shownIn, ...(picture?.of === undefined ? [] : [picture.of])].filter((id) => !byId.has(id)).map((id) => `${name}: ${id}`))
  assert.deepEqual(lost, [], 'web/catalog/list/ has no such element.')
})

void test('each element has exactly one entry in the dictionary', () => {
  const linked = ALL.flatMap(({ elements = [] }) => elements)
  assert.deepEqual(ELEMENTS.map(({ id }) => id).filter((id) => !linked.includes(id)), [], 'Add the element to an entry in web/catalog/terms/things.ts, or write a new entry.')
  assert.deepEqual(twice(linked), [], 'Two entries are about this element. Use `shownIn` for a part of it.')
})

void test('no two entries share a name', () => {
  // As in the search, "the ring" and "Ring" are one name.
  const plain = (name: string) => name.toLowerCase().replaceAll(/['’"]/g, '').replace(/^the /, '')
  assert.deepEqual(twice(ALL.flatMap(({ name, also = [] }) => [name, ...also].map(plain))), [], 'One name has one thing. Give one of the two entries another name.')
  assert.deepEqual(twice(ALL.map(anchorOf)), [])
})

void test('the picture of an entry exists', () => {
  const lost = ALL.flatMap(({ name, elements = [], shownIn = [], picture }) => {
    if (!picture) return []
    const of = picture.of ?? elements[0] ?? shownIn[0]
    return byId.get(of ?? '')?.states.some((state) => state.name === picture.state) ? [] : [`${name}: "${picture.state}" of ${String(of)}`]
  })
  assert.deepEqual(lost, [], 'The element has no such state.')
})

void test('a planned thing names its decision, and has no element and no picture', () => {
  const decisions = readFileSync(new URL('../../docs/DECISIONS.md', import.meta.url), 'utf8')
  assert.deepEqual(ALL.flatMap(({ planned = [] }) => planned).filter((id) => !decisions.includes(`| ${id} |`)), [])
  assert.deepEqual(ALL.filter(({ planned, elements, picture }) => planned && (planned.length === 0 || elements || picture)).map(({ name }) => name), [], 'The thing is built. Remove `planned`.')
})

void test('each entry has short sentences, and a thing has a place', () => {
  assert.deepEqual(TERMS.things.filter(({ where }) => !where).map(({ name }) => name), [])
  const long = ALL.filter(({ text }) => !text.endsWith('.') || text.split(/(?<=[.:]) /).some((sentence) => sentence.split(' ').length > 27) || text.length > 260)
  assert.deepEqual(long.map(({ name }) => name), [])
})

void test('the entry "Budget" has the numbers of the rooms', () => {
  const text = TERMS.work.find(({ name }) => name === 'Budget')?.text ?? ''
  for (const file of ['books/bookRoom.ts', 'films/filmRoom.ts']) {
    const found = /drawCalls: (\d+), triangles: ([\d_]+)/.exec(readFileSync(new URL(`../src/world/rooms/${file}`, import.meta.url), 'utf8'))
    assert.ok(found, file)
    for (const number of found.slice(1)) assert.ok(text.includes(number.replaceAll('_', ',')), `${file} has the budget ${number}. Change the entry in web/catalog/terms/work.ts.`)
  }
})

const find = (query: string) => ALL.map((term) => ({ name: term.name, rank: rankOf(query, [term.name, ...(term.also ?? [])], term.text) })).filter(({ rank }) => rank > 0).sort((a, b) => a.rank - b.rank).map(({ name }) => name)

void test('the search finds the names of the reports first', () => {
  const first = { 'the ring': 'Ring of old labels', "the crate's strip": "Crate's strip", 'crate’s strip': "Crate's strip", "the lever's counter": 'Counter of the lever', '1/24': 'Counter of the lever', 'the toothed rim': 'Toothed rim', cart: 'Reading wheel', 'wishlist cart': 'Reading wheel', trolley: 'Reading wheel', 'the lamp frame': 'Lamp frame', TRAPDOOR: 'Trapdoor', 'as it was': 'As it was', landed: 'Merged', safari: 'WebKit' }
  assert.deepEqual(Object.fromEntries(Object.keys(first).map((query) => [query, find(query)[0]])), first)
})

void test('the search finds a part of a word, all words in any order, and words of the sentences', () => {
  assert.equal(rankOf('trapd', ['Trapdoor'], ''), 2)
  assert.equal(rankOf('apdoo', ['Trapdoor'], ''), 3)
  assert.equal(rankOf('penin', ['Trapdoor'], 'The opening in the floor.'), 4)
  assert.ok(find('label old').includes('Ring of old labels'))
  assert.ok(find('luggage tag').includes('Label case'))
  assert.equal(rankOf('ISBN title', ['Catalog card'], 'Write an ISBN or a title on it.'), 4)
  assert.equal(rankOf('zebra', ['Crate'], 'The box.'), 0)
  assert.equal(find(' ').length, ALL.length)
})

void test('the search works without its module, as in the script of the page', () => {
  const inPage = runInNewContext(`(${rankOf.toString()})`) as typeof rankOf
  assert.equal(inPage('the crate’s ring', ["Crate's ring"], ''), 1)
})
